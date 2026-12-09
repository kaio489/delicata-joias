# Delicata Joias

Este projeto usa o Supabase já configurado no projeto `delicata-joias` da Vercel. O pacote contém a vitrine, o painel, a função `api/store.js`, a configuração da Vercel, o vídeo e os testes.

## Publicar pelo GitHub

1. Extraia o ZIP e envie o **conteúdo** para a raiz da branch `main` do repositório `kaio489/delicata-joias`. Na raiz, confira se ficaram `index.html`, `package.json`, `package-lock.json`, `vercel.json` e a pasta `api` com `store.js`. Inclua também o vídeo.
2. Use o projeto Vercel existente `delicata-joias`. Ele já tem o domínio da loja e a integração com o GitHub. A regra de build verifica a presença de `api/store.js`, `package.json` e `vercel.json` na raiz.
3. A função lê `DELICATA_SUPABASE_DATABASE_URL` do ambiente da Vercel. Mantenha a configuração que está em produção. Para testar em uma prévia com banco, configure a variável no ambiente Preview com o banco de testes correspondente. Este pacote pressupõe o esquema `delicata_runtime` existente no Supabase.
4. Aguarde o deploy aparecer como **Ready** na Vercel. No domínio publicado, confira o catálogo e o vídeo. No painel, use **Valores a receber → Editar / Receber** para conferir os botões **−** e **+**. Use um pedido de teste para conferir a gravação.

## Rodar as verificações locais

Use Node.js 24 e execute:

```sh
npm ci
npm test
```

Os testes locais conferem a sintaxe do site, as referências de publicação, o cálculo das parcelas, o envio do plano pelo editor e as respostas iniciais da API. Os testes rodam sem credenciais e sem gravar pedidos. Abrir o HTML diretamente exibe a vitrine estática. A conexão do painel exige que a função da Vercel esteja atendendo no mesmo endereço do site.
