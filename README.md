# Discografias

Site simples no GitHub Pages para registrar os álbuns escutados, avaliar cada faixa de 0 a 10 e organizar a lista de discos que ainda quero ouvir.

## Páginas

- **Início (`index.html`)**: painel de resumo com Big Numbers (*Melhor banda*, *Melhor álbum*, *Melhor estilo*, *Média geral*), **Notas por estilo musical**, **Notas por banda** e ranking dos álbuns avaliados.
- **Ouvindo agora (`ouvindo-agora.html`)**: exibe os álbuns marcados como *Ouvindo* — ou qualquer álbum clicado nas demais páginas — com a lista de faixas, campo único para dar nota de 0 a 10 ao álbum e status (`Escutado` / `Ouvindo` / `Quero ouvir`).
- **Álbuns (`albuns.html`)**: grade minimalista com ano, nome, capa e nota final, dividida alfabeticamente pelo nome da banda com barra A–Z e filtro entre **Todos**, **Escutado** e **Quero ouvir**.
- **Linha do Tempo (`linha-do-tempo.html`)**: linha cronológica compacta de **1900 até 2026** organizada por décadas e anos, com régua rápida e filtro por gênero musical.

## Como adicionar novos álbuns

1. Salve a capa do álbum em `assets/covers/`.
2. Adicione um novo item em `data/albums.json` com `"status": "listened"` (Escutado) ou `"status": "want"` (Quero ouvir).
3. As notas e mudanças de status feitas no site ficam salvas automaticamente no navegador (`localStorage`). Para salvar permanentemente no repositório, clique em **Copiar JSON** e cole o conteúdo em `data/albums.json`.
