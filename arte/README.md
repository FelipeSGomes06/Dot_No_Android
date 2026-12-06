# Arte do Red

O Red é um modelo 3D em three.js (`red3d/index.html`). O widget Android não roda 3D, então a animação vira quadros WebP prontos, com fundo transparente.

| Arquivo | O que é |
|---|---|
| `red3d/index.html` | Modelo e animação dos três estados, com prévia sobre fundo xadrez |
| `red3d/quadros.json` | `fps`, `tamanho` em px e duração do loop de cada estado, em segundos. O app Android lê as mesmas medidas daqui |
| `red3d/gerar_quadros.py` | Servidor local que serve a página e grava em WebP os quadros que ela envia |
| `red3d/quadros/<estado>/red_<estado>_NN.webp` | Quadros gerados, em ordem, com o loop fechando sem emenda |
| `dot3d/previa.html` | Prévia do Dot em 3D (Pelúcia, Veludo e Liso) nos três estados, ao lado do widget com relógio. Ainda não entra no app |

Estados: `manha` (5h às 12h, caneca de café), `normal` (12h às 19h, balança a cabeça com o fone) e `noite` (19h às 5h, gorro e Zzz, sem fone).

## Gerar de novo

```
python arte/red3d/gerar_quadros.py
```

Abra http://localhost:8765 e clique em **Gerar quadros**. O servidor apaga os quadros antigos de cada estado antes de gravar os novos. Depois confira:

```
python arte/red3d/gerar_quadros.py --verificar
```

A página carrega o three.js r128 do cdnjs, então gerar exige internet.

## Uso no Android

Copie as pastas para `res/drawable-nodpi/`. No widget, um `ViewFlipper` com um `ImageView` por quadro, na ordem dos números, e `flipInterval` = 1000 / `fps` (83 ms a 12 fps).
