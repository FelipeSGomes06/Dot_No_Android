# Dot no Android

**O Red conta as notícias na tela inicial do seu celular.**

O Red é um personagem 3D que escolhe, escreve e publica notícias de IA (fofocas do mundo da IA incluídas), hardware e F1. As edições são escritas num painel web privado, por um editor ou pelo Dot, uma automação. O app e o widget Android mostram a última edição. O widget com relógio foi feito para substituir o relógio padrão da tela inicial: a hora de um lado e o Red contando a manchete do outro.

O Red troca de roupa conforme a hora do celular: café de manhã, fone à tarde, pijama à noite. Quem preferir pode trocar o Red pelo **Dot**.

```
 painel web (editor ou Dot)          celular Android
          │  publica                       ▲  lê GET /api/v1/edicao
          ▼                                │  (credencial de leitura)
   ┌──────────────────────────────────────────────┐
   │  red: um binário Rust (Axum + SQLite)        │
   │  painel · API do editor · API de leitura     │
   └──────────────────────────────────────────────┘
```

Cada credencial de leitura pertence a uma **conta**. O dono vê todas as contas. Um amigo com conta própria, e o editor ou Dot dele, só vê a dele. Assim, cada amigo recebe notícias escritas para ele, pelo nome. Detalhes em [Contas de amigos](docs/OPERACAO.md#contas-de-amigos).

## O que tem aqui

| Pasta | Conteúdo |
|---|---|
| [`backend/`](backend/) | Servidor em Rust (Axum, Tokio, SQLite com migrações em `migrations/`) |
| [`painel/`](painel/) | Painel do editor em SvelteKit + TypeScript (build estático) |
| [`android/`](android/) | App e widgets Android (Kotlin, Compose, Glance): [docs/ANDROID.md](docs/ANDROID.md) |
| [`arte/`](arte/) | Red e Dot em 3D (three.js) e os quadros WebP da animação: [arte/README.md](arte/README.md) |
| [`video_inaugural/`](video_inaugural/) | O vídeo de lançamento, animado em three.js com narração: [NOTAS.md](video_inaugural/NOTAS.md) |
| [`testes/`](testes/) | Servidor local, `e2e.py` (87 verificações), ensaio de backup e restauração |
| [`docs/`](docs/) | [Operação](docs/OPERACAO.md), [guia do Dot para publicar](docs/DOT_PUBLICAR.md), [ponte Minecraft](docs/OPERACAO.md#ponte-minecraft-dotopia), [contrato do Android](docs/CONTRATO_ANDROID.md), [decisões](docs/DECISOES.md) |

## Passo a passo

### Do que você precisa

- **Docker**, para compilar e testar o servidor e o painel (não precisa instalar Rust nem Node).
- **JDK 17+ e o Android SDK**, só para compilar o app.
- **Python 3**, só para a arte e o vídeo.
- **Bash**: no Windows, o Git Bash serve.

### 1. Compile o servidor e o painel

```bash
git clone https://github.com/FelipeSGomes06/Dot_No_Android.git
cd Dot_No_Android
docker build --output type=local,dest=dist .
```

O build roda os testes do Rust e deixa em `dist/` o binário `red` (Linux, estático) e a pasta `painel/`.

### 2. Suba o servidor local

```bash
bash testes/servidor-local.sh
```

Isso sobe `dist/` num contêiner com banco novo em **http://127.0.0.1:8787** e cria o editor `felipe`. A senha dele fica em `testes/.senha-editor-local`, que o Git ignora.

### 3. Publique a primeira edição

1. Abra http://127.0.0.1:8787 e entre com `felipe` e a senha do passo 2.
2. Clique em **Nova edição** e depois em **+ Adicionar matéria**. Preencha título, chamada na voz do Red, resumo, categoria e fonte.
3. Marque a manchete e clique em **Publicar**.

O Dot publica sem navegador, pela API, com `curl`. Para ensinar o caminho a ele, entregue o guia [docs/DOT_PUBLICAR.md](docs/DOT_PUBLICAR.md) com o endereço do Red, o usuário e a senha. O resumo para quem opera está em [docs/OPERACAO.md](docs/OPERACAO.md#publicar-pela-api-dot).

### 4. Crie a credencial do celular

No painel, abra **Credenciais**, digite o nome do aparelho e clique em **Criar credencial** e depois em **Copiar token**. O token aparece uma vez só. Pelo terminal:

```bash
docker exec red-teste /app/red leitura criar "Meu celular"
```

### 5. Instale o app e o widget

```bash
cd android
./gradlew assembleDebug
```

1. Instale `android/app/build/outputs/apk/debug/app-debug.apk` no celular. O build de debug aceita servidor local: no emulador, use `http://10.0.2.2:8787`.
2. Abra o app, cole o endereço e o token e toque em **Testar e conectar**.
3. Segure a tela inicial → **Widgets** → **Red** ou **Red com relógio**.

O app de release só aceita HTTPS. Para usar o celular fora de casa, ponha o servidor atrás de um proxy reverso com HTTPS (Caddy, nginx etc.); o `red` escuta só em `127.0.0.1`. Assinatura, widgets e as decisões do app estão em [docs/ANDROID.md](docs/ANDROID.md).

### 6. Rode os testes (opcional)

```bash
RED_USUARIO=felipe RED_SENHA="$(cat testes/.senha-editor-local)" RED_REINICIAR="docker restart red-teste" python -I testes/e2e.py
bash testes/backup-restauro.sh
cd android && ./gradlew testDebugUnitTest
```

### 7. Mexa na arte (opcional)

```bash
python arte/gerar_quadros.py red3d     # ou dot3d
```

Abra http://localhost:8765 e clique em **Gerar quadros**. O próximo build do app já usa os quadros novos. Mais em [arte/README.md](arte/README.md).

### 8. Assista e exporte o vídeo (opcional)

```bash
python video_inaugural/scripts/servidor.py 8770 video_inaugural/publico
```

Abra http://localhost:8770 para ver a prévia com som. Para gerar o MP4 de 1080p:

```bash
pip install imageio-ffmpeg pillow
python video_inaugural/scripts/exportar.py 8771
```

Abra http://localhost:8771 e rode `(await import('./exportar.js')).exportar()` no console do navegador. Deixe a aba na frente até o fim. Depois:

```bash
python video_inaugural/scripts/codificar.py
```

O vídeo sai em `video_inaugural/saida/video_inaugural.mp4`. Os detalhes estão em [video_inaugural/NOTAS.md](video_inaugural/NOTAS.md).

## Segurança

- Senhas (argon2id) e tokens (SHA-256) só existem como hash no banco. Não há segredo em arquivo, variável de ambiente ou Git.
- Cookie de sessão `__Host-` HttpOnly, Secure e SameSite=Strict, CSRF em toda escrita e limite de tentativas de login.
- No celular, o token fica cifrado com uma chave do Android Keystore, e o backup do app vem desligado.

O resumo completo está em [docs/OPERACAO.md](docs/OPERACAO.md#segurança-em-uma-linha-cada).

## Créditos

- [three.js](https://threejs.org) (licença MIT), incluído em `video_inaugural/publico/vendor/`.
- Fonte [Baloo 2](https://fonts.google.com/specimen/Baloo+2) (SIL Open Font License), incluída em `android/app/src/main/res/font/`.
- Os efeitos sonoros opcionais do vídeo vêm do [Mixkit](https://mixkit.co) e não estão no repositório. Sem eles, o vídeo usa sons sintetizados.
