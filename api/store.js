import { createHash } from 'node:crypto';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { attachDatabasePool, ipAddress } from '@vercel/functions';

const rootCertificate = `-----BEGIN CERTIFICATE-----
MIIDxDCCAqygAwIBAgIUbLxMod62P2ktCiAkxnKJwtE9VPYwDQYJKoZIhvcNAQEL
BQAwazELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMB4XDTIxMDQyODEwNTY1M1oXDTMxMDQyNjEwNTY1M1ow
azELMAkGA1UEBhMCVVMxEDAOBgNVBAgMB0RlbHdhcmUxEzARBgNVBAcMCk5l
dyBDYXN0bGUxFTATBgNVBAoMDFN1cGFiYXNlIEluYzEeMBwGA1UEAwwVU3VwYWJh
c2UgUm9vdCAyMDIxIENBMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqQXW
QyHOB+qR2GJobCq/CBmQ40G0oDmCC3mzVnn8sv4XNeWtE5XcEL0uVih7Jo4Dkx1Q
DmGHBH1zDfgs2qXiLb6xpw/CKQPypZW1JssOTMIfQppNQ87K75Ya0p25Y3ePS2t2
GtvHxNjUV6kjOZjEn2yWEcBdpOVCUYBVFBNMB4YBHkNRDa/+S4uywAoaTWnCJLUi
cvTlHmMw6xSQQn1UfRQHk50DMCEJ7Cy1RxrZJrkXXRP3LqQL2ijJ6F4yMfh+Gyb4
O4XajoVj/+R4GwywKYrrS8PrSNtwxr5StlQO8zIQUSMiq26wM8mgELFlS/32Uclt
NaQ1xBRizkzpZct9DwIDAQABo2AwXjALBgNVHQ8EBAMCAQYwHQYDVR0OBBYEFKjX
uXY32CztkhImng4yJNUtaUYsMB8GA1UdIwQYMBaAFKjXuXY32CztkhImng4yJNUt
aUYsMA8GA1UdEwEB/wQFMAMBAf8wDQYJKoZIhvcNAQELBQADggEBAB8spzNn+4VU
tVxbdMaX+39Z50sc7uATmus16jmmHjhIHz+l/9GlJ5KqAMOx26mPZgfzG7oneL2b
VW+WgYUkTT3XEPFWnTp2RJwQao8/tYPXWEJDc0WVQHrpmnWOFKU/d3MqBgBm5y+6
jB81TU/RG2rVerPDWP+1MMcNNy0491CTL5XQZ7JfDJJ9CCmXSdtTl4uUQnSuv/Qx
Cea13BX2ZgJc7Au30vihLhub52De4P/4gonKsNHYdbWjg7OWKwNv/zitGDVDB9Y2
CMTyZKG3XEu5Ghl1LEnI3QmEKsqaCLv12BnVjbkSeZsMnevJPs1Ye6TjjJwdik5P
o/bKiIz+Fq8=
-----END CERTIFICATE-----
`;
let pool;
function database() {
  if (pool) return pool;
  const config = new URL(process.env.DELICATA_SUPABASE_DATABASE_URL);
  if (!config.hostname.endsWith('.supabase.com') || config.protocol !== 'postgresql:') {
    throw new Error('Expected a Supabase PostgreSQL connection.');
  }
  config.searchParams.delete('sslmode');
  config.searchParams.delete('ssl');
  config.searchParams.delete('sslrootcert');
  config.searchParams.delete('sslcert');
  config.searchParams.delete('sslkey');
  const connectionPool = new Pool({
    connectionString: config.href, ssl: { ca: rootCertificate, rejectUnauthorized: true },
    max: 3, idleTimeoutMillis: 20000, connectionTimeoutMillis: 8000,
    allowExitOnIdle: true, statement_timeout: 24000,
  });
  attachDatabasePool(connectionPool);
  pool = connectionPool;
  return pool;
}
const encodeGzip = promisify(gzip);
const hash = value => createHash('sha256').update(value).digest('hex');
const actions = new Set(['catalog','login','order','logout','snapshot','product','stock','order_update','expense','expense_delete','settings','password','category','order_delete','receivable']);
const publicActions = new Set(['catalog','login','order']);
const paymentMethods = new Set(['Cartão','Pix','Dinheiro','Cartão de crédito','Cartão de débito']);
const idPattern = /^[a-z0-9-]{1,100}$/i;
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

async function reply(req, res, value, status = 200) {
  let body = Buffer.from(JSON.stringify(value));
  if (body.length > 500000 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) {
    body = await encodeGzip(body);
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (status === 429) res.setHeader('Retry-After', '900');
  return res.status(status).end(req.method === 'HEAD' ? undefined : body);
}

function cover(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') return bytes;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(offset + 4);
    const end = offset + 8 + size;
    if (end > bytes.length) break;
    if (bytes.toString('ascii', offset, offset + 4) === 'JGAL') {
      const result = Buffer.from(bytes.subarray(0, offset));
      result.writeUInt32LE(result.length - 8, 4);
      return result;
    }
    offset = end + (size % 2);
  }
  return bytes;
}

async function imageReply(req, res, url) {
  const id = url.searchParams.get('image') || '';
  if (!idPattern.test(id)) return reply(req, res, { error: 'Imagem inválida.' }, 400);
  const { rows: [product] } = await database().query('select * from delicata_runtime.product_image($1)', [id]);
  const matched = /^data:(image\/(?:webp|png|jpeg));base64,([a-z0-9+/=]+)$/i.exec(product?.image || '');
  if (!matched) return reply(req, res, { error: 'Imagem indisponível.' }, 404);
  const bytes = Buffer.from(matched[2], 'base64');
  const full = url.searchParams.get('full') === '1';
  const versioned = url.searchParams.get('v') === String(product.version);
  res.setHeader('Content-Type', matched[1]);
  if (versioned) res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
  return res.status(200).end(req.method === 'HEAD' ? undefined : full ? bytes : cover(bytes));
}

function validOrder(p) {
  const c = p.customer;
  if (!uuidPattern.test(p.id || '') || !Array.isArray(p.items) || p.items.length < 1 || p.items.length > 50 ||
      !isObject(c) || typeof c.name !== 'string' || c.name.trim().length < 2 || c.name.length > 100 ||
      typeof c.phone !== 'string' || !/^\d{10,15}$/.test(c.phone.replace(/\D/g, '')) ||
      !paymentMethods.has(c.payment) || !['delivery','pickup'].includes(c.mode)) return false;
  if (c.mode === 'delivery' && (!['street','number','district','city'].every(key => typeof c[key] === 'string' && c[key].trim().length > 0) ||
      typeof c.cep !== 'string' || !/^\d{5}-?\d{3}$/.test(c.cep))) return false;
  return p.items.every(row => isObject(row) && idPattern.test(row.id || '') && Number.isInteger(row.quantity) &&
    row.quantity >= 1 && row.quantity <= 99 && (row.option === undefined || typeof row.option === 'string'));
}

function adaptProducts(result, url) {
  const catalog = result.store || result;
  if (!Array.isArray(catalog.products)) return;
  for (const p of catalog.products) {
    if (!p.has_image || p.image) continue;
    const image = new URL('/api/store', url);
    image.searchParams.set('image', p.id);
    image.searchParams.set('v', p.version);
    p.image = image.href;
  }
}

export default async function store(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'content-type,authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS,HEAD');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    const host = String(req.headers.host || '');
    if (!/^[a-z0-9.-]+(?::[0-9]+)?$/i.test(host)) return reply(req, res, { error: 'Endereço inválido.' }, 400);
    const url = new URL(req.url, 'https://' + host);
    if (req.method === 'GET' || req.method === 'HEAD') return await imageReply(req, res, url);
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST, OPTIONS, HEAD');
      return reply(req, res, { error: 'Método inválido.' }, 405);
    }

    let raw = req.body;
    if (raw === undefined) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += Buffer.byteLength(chunk);
        if (size > 1800000) return reply(req, res, { error: 'Arquivo muito grande.' }, 413);
        chunks.push(Buffer.from(chunk));
      }
      raw = Buffer.concat(chunks);
    }
    const encoded = Buffer.isBuffer(raw) ? raw.toString() : typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (!encoded) return reply(req, res, { error: 'Dados inválidos.' }, 400);
    if (Buffer.byteLength(encoded) > 1800000) return reply(req, res, { error: 'Arquivo muito grande.' }, 413);
    let value;
    try { value = JSON.parse(encoded); }
    catch { return reply(req, res, { error: 'Dados inválidos.' }, 400); }
    if (!isObject(value) || !actions.has(value.action) || !isObject(value.payload ?? {})) {
      return reply(req, res, { error: 'Ação ou dados inválidos.' }, 400);
    }

    const { action } = value;
    const payload = value.payload ?? {};
    const token = /^Bearer ([a-f0-9]{64})$/i.exec(String(req.headers.authorization || ''))?.[1];
    if (!token && !publicActions.has(action)) return reply(req, res, { error: 'Sua sessão expirou. Entre novamente.' }, 401);
    if (action === 'login' && (typeof payload.username !== 'string' || payload.username.length > 100 ||
        typeof payload.password !== 'string' || payload.password.length > 128)) {
      return reply(req, res, { error: 'Login ou senha incorretos.' }, 401);
    }
    if (action === 'order' && (Buffer.byteLength(encoded) > 25000 || !validOrder(payload))) {
      return reply(req, res, { error: 'Confira os dados do pedido.' }, 400);
    }
    if (['catalog', 'snapshot', 'login'].includes(action)) payload.lite = true;

    const incoming = new Headers(Object.entries(req.headers).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]));
    const client = String(req.headers['x-vercel-forwarded-for'] || ipAddress({ headers: incoming }) || 'unknown').split(',')[0].trim();
    const { rows: [row] } = await database().query('select delicata_runtime.dispatch($1,$2::jsonb,$3,$4) as data', [
      action, JSON.stringify(payload), token ? hash(token) : '', hash(client),
    ]);
    if (!row?.data) throw new Error('Empty database response');
    const status = row.data.code;
    if (row.data.error) return reply(req, res, row.data, Number.isInteger(status) && status >= 400 && status < 600 ? status : 400);
    adaptProducts(row.data, url);
    return reply(req, res, row.data);
  } catch (error) {
    if (error.code === 'P0001') return reply(req, res, { error: error.message }, 400);
    if (['22P02','22003','23502','23503','23514'].includes(error.code)) {
      return reply(req, res, { error: 'Confira os dados antes de continuar.' }, 400);
    }
    console.error('delicata-supabase', { code: error.code || 'internal', name: error.name });
    return reply(req, res, { error: 'O serviço está temporariamente indisponível. Tente novamente.' }, 503);
  }
}
