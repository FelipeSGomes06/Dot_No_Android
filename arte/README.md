# Arte do Red e do Dot

Os personagens são modelos 3D em three.js: o Red (`red3d/index.html`, o padrão do app) e o Dot (`dot3d/index.html`, a opção para quem preferir; o app troca em "Quem conta as notícias?"). O widget Android não roda 3D, então a animação vira quadros WebP prontos, com fundo transparente. Os dois têm os mesmos estados, durações e tamanho.

| Arquivo | O que é |
|---|---|
| `red3d/index.html` | Modelo e animação dos três estados, com prévia sobre fundo xadrez |
| `red3d/quadros.json` | `fps`, `tamanho` em px e duração do loop de cada estado, em segundos. O app Android lê as mesmas medidas daqui |
| `red3d/quadros/<estado>/red_<estado>_NN.webp` | Quadros gerados, em ordem, com o loop fechando sem emenda |
| `dot3d/index.html`, `dot3d/quadros.json`, `dot3d/quadros/` | O Dot no acabamento Veludo, no mesmo formato do Red: `dot_<estado>_NN.webp`. O pelo é desenhado no dobro do tamanho e reduzido ao gravar |
| `dot3d/previa.html` | A prévia usada para escolher o Dot: Pelúcia, Veludo e Liso nos três estados, ao lado do widget com relógio |
| `gerar_quadros.py` | Servidor local que serve a página de um personagem e grava em WebP os quadros que ela envia |

Estados: `manha` (5h às 12h, caneca de café), `normal` (12h às 19h, balança a cabeça com o fone) e `noite` (19h às 5h, gorro e Zzz, sem fone). O Dot pisca uma vez por loop de dia e dorme de olhos fechados, de touca, com as orelhas passando por ela.

## Gerar de novo

```
python arte/gerar_quadros.py red3d
```

(ou `dot3d` para o Dot). Abra http://localhost:8765 e clique em **Gerar quadros**. O servidor apaga os quadros antigos de cada estado antes de gravar os novos. Depois confira:

```
python arte/gerar_quadros.py red3d --verificar
```

A página carrega o three.js r128 do cdnjs, então gerar exige internet.

## Uso no Android

O build do app copia as pastas `quadros/` dos dois personagens para `drawable-nodpi` (tarefa `copiarQuadros` em `android/app/build.gradle.kts`). Regerar a arte atualiza o app no próximo build.
