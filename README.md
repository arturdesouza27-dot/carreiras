# Auxiliar de Carreira

Atualizações automáticas do programa de PC **Auxiliar de Carreira**, um app de fã para acompanhar o modo carreira (notícias, coletivas, diretoria, scouting).

O programa confere `app/versao.json` a cada 3 horas e baixa só os arquivos que mudaram, conferindo o SHA-256 de cada um.

- `app/`: arquivos do app que o programa baixa.
- `app/programa/`: o programa (.exe). Ele não é trocado sozinho: a atualização automática baixa só as telas.
- `codigo-do-programa/`: o código-fonte do programa (C#).

App de fã, sem ligação com a EA. Este repositório não contém imagens, escudos ou arquivos do jogo.
