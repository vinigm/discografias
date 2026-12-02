# Discografias

Site simples no GitHub Pages para registrar os álbuns escutados, avaliar cada faixa de 0 a 10 e organizar a lista de discos que ainda quero ouvir.

## Páginas

- **Início (`index.html`)**: painel de resumo com Big Numbers (*Melhor banda*, *Melhor álbum*, *Melhor estilo*, *Média geral*), **Notas por estilo musical**, **Notas por banda** e ranking dos álbuns avaliados.
- **Ouvindo agora (`ouvindo-agora.html`)**: exibe os álbuns marcados como *Ouvindo* — ou qualquer álbum clicado nas demais páginas — com a lista de faixas, campo único para dar nota de 0 a 100 ao álbum e status (`Escutado` / `Ouvindo` / `Quero ouvir`).
- **Álbuns (`albuns.html`)**: grade minimalista com ano, nome, capa e nota final (`0–100`), dividida alfabeticamente pelo nome da banda com barra A–Z, barra lateral multiselect de bandas e filtro entre **Todos**, **Ouvindo agora**, **Escutado** e **Quero ouvir**.
- **Linha do Tempo (`linha-do-tempo.html`)**: linha cronológica compacta de **1900 até 2026** organizada por décadas e anos, com filtro de status, gênero musical (contagem de artistas), barra lateral de bandas e régua rápida.

## Como salvar suas notas no GitHub

Clique no botão **Salvar** (no topo ou no card do álbum). Na primeira vez, cole um Personal Access Token do GitHub com permissão de leitura/escrita em **Contents** neste repositório — a partir daí suas notas e status ficam salvos em `data/progress.json` e sincronizados entre PC e celular.
