# ♞ Xadrez 3D

Xadrez em 3D para jogar no navegador, inspirado na experiência do chess.com.

## Recursos

- Tabuleiro e peças 3D (Three.js) com sombras, câmera orbital, visão de cima e giro do tabuleiro
- Regras completas: roque, en passant, promoção, xeque-mate, afogamento, repetição tripla, regra dos 50 lances e material insuficiente
- Jogar contra o computador (10 níveis, de ~400 a ~2200) ou contra um amigo no mesmo dispositivo
- Relógios (1, 2|1, 3|2, 5, 10, 15|10 e 30 min) com incremento
- Barra de avaliação, dicas, voltar lance, revisão da partida, setas e marcações com o botão direito
- Exportação PGN/FEN, posição inicial personalizada e partida salva automaticamente
- Sons sintetizados, atalhos de teclado e layout responsivo (funciona no celular)

## Rodar localmente

Qualquer servidor estático serve, por exemplo:

```
python -m http.server 8000
```

e abra http://localhost:8000.

## Estrutura

- `js/engine.js` — regras, geração de lances (validada por perft), SAN/FEN e avaliação
- `js/ai.js` / `js/ai-worker.js` — busca alfa-beta com tabela de transposição, rodando num Web Worker
- `js/pieces.js` — geometria procedural das peças
- `js/main.js` — cena 3D, interface e lógica da partida
