# Hora do Remedio

Aplicativo web instalavel para lembrar idosos e cuidadoras sobre horarios de remedios.

## Como abrir localmente

Como o app agora usa `manifest` e `service worker`, o ideal e servir os arquivos por HTTP local em vez de abrir o HTML direto no navegador.

Exemplos:

```powershell
cd C:\Users\Leonardo\Documents\CODEX
python -m http.server 8080
```

Depois abra:

`http://localhost:8080`

## Como publicar

Opcoes simples:

- Netlify
- Vercel
- GitHub Pages
- Cloudflare Pages

Basta subir estes arquivos estaticos:

- `index.html`
- `styles.css`
- `app.js`
- `manifest.webmanifest`
- `service-worker.js`
- pasta `icons`

## Instalar no celular

### Android

1. Abra o link publicado no Chrome.
2. Toque em `Adicionar a tela inicial` ou `Instalar app`.
3. Permita notificacoes quando o app pedir.

### iPhone

1. Abra o link publicado no Safari.
2. Toque em `Compartilhar`.
3. Toque em `Adicionar a Tela de Inicio`.
4. Abra o app instalado pela tela inicial.
5. Permita notificacoes quando o iPhone pedir.

## Importante

- Para `service worker` e notificacoes, o app precisa estar em `https`.
- Em iPhone, as notificacoes web funcionam melhor quando o app esta instalado na tela inicial.
- Som e notificacoes em segundo plano no celular ainda sao menos confiaveis que um app nativo.

## Proximo passo recomendado

Se quiser confiabilidade maior para alarmes recorrentes, o proximo salto e transformar este projeto em app nativo com `React Native` ou `Flutter`.
