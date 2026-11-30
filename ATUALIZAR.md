# Ao atualizar o site

Os arquivos `.js` e `.css` são carregados com `?v=AAAAMMDD` (ex.: `script.js?v=20261130`).
Sempre que alterar algum deles, troque esse número nos três HTML (`index.html`, `fotos.html`,
`presencas.html`) para obrigar os celulares a baixarem a versão nova em vez da cópia guardada.

```bash
sed -i -E 's/\?v=[0-9]+/?v=NOVA_DATA/g' index.html fotos.html presencas.html
```
