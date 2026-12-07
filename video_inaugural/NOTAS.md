# Vídeo inaugural do Red — notas de produção

Estado: **aprovado e exportado** (o Felipe aprovou a versão final e autorizou a exportação em 7/12/2026). Arquivo: `saida/video_inaugural.mp4`. Qualquer mudança nova volta para revisão antes de exportar de novo.

## Como abrir a prévia

O servidor é a configuração `video-inaugural` em `.claude/launch.json` (sem cache):

```
python video_inaugural/scripts/servidor.py 8770 video_inaugural/publico
```

Abra http://localhost:8770. Espaço = play/pausa, ←/→ = ±2 s, Home = início; botões de cena na barra.

## Áudio

- Originais intocados em `audios/`. Cópias WAV 48 kHz mono em `trabalho/bruto/`, limpas em `trabalho/limpo/`.
- `scripts/transcrever.py`: faster-whisper large-v3 (CPU) com tempo por palavra → `trabalho/transcricao.json`.
- `scripts/montar_audio.py`: passa-alta 75 Hz + afftdn leve (o piso das tomadas já é −85 dBFS), ganho por tomada (não por frase) para igualar o nível, 24 falas cortadas pelo início/fim audível (limiar −50 dBFS em janelas de 10 ms) e coladas com **0,5 s exatos** entre fim audível e início audível, inclusive dentro do mesmo arquivo. Som ambiente: ruído rosado abafado a −68 dBFS contínuo. Saída a −16 LUFS com limitador. O script verifica as pausas no arquivo final (assert ±30 ms).
- Decisão: em `7.m4a`, a hesitação de 1,2 s em "no futuro … ele não aparece" virou fronteira de fala (0,5 s). Todas as demais pausas internas de frase foram mantidas.
- Saídas: `publico/narracao.wav` (82,7 s) e `publico/falas.json` (tempos de cada fala e palavra).
- Efeitos gravados da [Mixkit](https://mixkit.co/free-sound-effects/) (`mixkit-cartoon-toy-whistle-616`, `mixkit-arrow-whoosh-1491`, `mixkit-typing-on-a-laptop-keyboard-2531`, em `audios/`). **Não vão para o Git** (a licença não permite redistribuir os arquivos): baixe-os da Mixkit para `audios/` e rode o script; sem eles, `audio.js` usa versões sintetizadas. Tratamento: `scripts/preparar_sons.py` corta, passa para 48 kHz mono e iguala o pico (−3 dBFS) em `publico/sons/`. Apito de brinquedo = entrada do Red caindo do céu (0,2 s; ele aterrissa em 1,25 s); digitação real = notebook (substitui as teclas sintetizadas); whoosh de flecha = todos os eventos `whoosh`, com velocidade pelo `dur`. Os demais efeitos continuam sintetizados em `audio.js`. Volume geral dos efeitos: `VOLUME_SFX` em `audio.js` (0,35), o mesmo na prévia e na exportação.

## Animação

- `publico/video.js`: o vídeo inteiro é `render(t)` (função pura do tempo). A narração entra em `N = 2,6 s` (tempo para reconhecer o Red). Duração total 90 s.
- Tempos das falas em `F` (s do vídeo = tempo em `falas.json` + N); ações em `A`. Se a narração mudar, atualizar `F`/`A`.
- Efeitos sonoros sintetizados em `publico/audio.js`, a partir da lista `video.sfx` — a mesma lista serve à prévia e à exportação (OfflineAudioContext).
- `publico/personagens.js`: Red portado de `arte/red3d` (three r128 → r180) + 7 Dots procedurais (nuvem, rosa com laço e fone, amarelo triangular com óculos e gravata, laranja com monóculo, sapo, coração com óculos escuros, azul com boina).
- Celular: `celular.js`/`tela.jpg` do modelo aprovado; a mensagem muda redesenhando só o interior do balão (canvas sobre a tela original). A notícia exibida é a manchete real já presente na tela do Felipe.
- Autoteste de colisão: no console da prévia, `(await import('./teste_colisoes.js')).verificar(video)` percorre o vídeo e lista personagens se atravessando (ou atravessando celular/servidor). Deve voltar `[]`; os contatos da gag estão liberados no próprio arquivo.
- Foto do Felipe: `publico/felipe.jpg` (recorte só do rosto de `trabalho/foto/original.jpg`); sem ela a polaroide mostra um lugar marcado.
- Realismo do celular (`celular.js`): vidro aditivo com reflexo do ambiente sobre a tela, moldura preta com verniz, queda de brilho por ângulo e uma RectAreaLight na frente da tela (`atualizarLuz`, segue o `screenPower`) que ilumina o Red, o fone e o chão. Sombra de contato sob o celular.
- Pós: `EffectComposer` com bloom (limiar 0,96) só no set B; o tone mapping sai no `OutputPass`. Cada quadro é `video.render(t)` seguido de `video.mostrar()`.

## Exportação

1. Servidor: configuração `video-exportar` em `.claude/launch.json` (`python video_inaugural/scripts/exportar.py 8771`); serve `publico/`, recebe o áudio e grava os quadros em `trabalho/quadros/`.
2. Abrir http://localhost:8771 **com a aba na frente** (em segundo plano o navegador desacelera para ~3 s por quadro) e rodar no console: `(await import('./exportar.js')).exportar()`. Progresso em `window.progressoExport`. Retoma sozinho: pula os quadros que já existem.
   - `publico/exportar.js` mixa narração + `video.sfx` (com `VOLUME_SFX`) num OfflineAudioContext → `trabalho/mix_final.wav` (float 32, 48 kHz, pico −1,05 dBFS) e renderiza `render(i/30)` + `mostrar()` a 1920×1080 em PNG, refazendo o tamanho se a janela mudar.
3. `python scripts/codificar.py`: confere 2700 quadros de 1920×1080 e codifica H.264 High CRF 16 (preset slow, yuv420p BT.709) + AAC 256 kb/s estéreo, `+faststart` → `saida/video_inaugural.mp4`.

Resultado conferido: 1:30,00, 1920×1080, 30 fps, áudio AAC 48 kHz estéreo a −16,3 LUFS, decodifica sem erro. `trabalho/quadros/` (1,4 GB) pode ser apagado; é refeito pelo passo 2.

## Pendências

- Nenhuma.
