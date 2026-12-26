# Auxiliar de Carreira

Atualizações automáticas do programa de PC **Auxiliar de Carreira**, um app de fã para acompanhar o modo carreira (notícias, coletivas, diretoria, scouting).

O programa confere `app/versao.json` a cada 3 horas e baixa só os arquivos que mudaram, conferindo o SHA-256 de cada um.

- `app/`: arquivos do app que o programa baixa.
- `app/programa/`: o programa (.exe). Ele não é trocado sozinho: a atualização automática baixa só as telas.
- `codigo-do-programa/`: o código-fonte do programa (C#).

App de fã, sem ligação com a EA. Este repositório não contém imagens, escudos ou arquivos do jogo.

## Dados do modo sem FIFA

O arquivo `app/jogo-dados.json` foi montado com dados abertos e é distribuído sob [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br):

- elencos, técnicos, patrocinadores, estádios e títulos: artigos da Wikipédia (CC BY-SA 4.0), vistos em dezembro de 2026;
- elencos e posições: Brasfoot Next (CC BY-SA 4.0);
- posições e nascimentos: base do FM23 publicada no Kaggle (CC BY-SA);
- datas de nascimento e títulos: Wikidata (CC0).

Os dados foram adaptados. A força dos jogadores é uma estimativa própria, e parte das datas de nascimento também foi estimada.
