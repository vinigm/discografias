# Discografias

Site simples no GitHub Pages para registrar os álbuns escutados, avaliar cada faixa de 0 a 10 e acompanhar a nota final de cada disco.

## Páginas

- **Início (`index.html`)**: exibe o álbum em destaque ("Ouvindo agora") com a lista de faixas e campos para dar notas de 0 a 10.
- **Álbuns (`albuns.html`)**: lista todos os álbuns registrados com a capa ao lado das músicas, notas por faixa e nota final.

## Como adicionar novos álbuns

1. Salve a capa do álbum em `assets/covers/`.
2. Adicione um novo item em `data/albums.json` (marque `"featured": true` no álbum que estiver ouvindo no momento).
3. As notas digitadas no site ficam salvas automaticamente no navegador (`localStorage`). Para salvar as notas definitivamente no repositório, clique em **Copiar JSON** e cole o conteúdo em `data/albums.json`.
