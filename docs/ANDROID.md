# Red no Android: app e widget

O app lê a edição publicada em `GET /api/v1/edicao` ([CONTRATO_ANDROID.md](CONTRATO_ANDROID.md)), guarda a última edição e mostra o Red no app e num widget redimensionável. Ele só lê: não publica nem edita nada.

**Personagem**: o Red é o padrão. Quem preferir pode trocar pelo **Dot** em "Quem conta as notícias?": na tela de conexão ou tocando no personagem no topo do app. A troca vale na hora para o app (cores rosa com o Dot) e para os dois widgets.

## Instalar e ver a primeira edição

1. **APK**: `android/app/build/outputs/apk/release/app-release.apk`. Copie para o celular e abra (o Android pede para permitir "instalar apps desta fonte").
2. **Credencial**: no painel, **Credenciais → nome do aparelho → Criar credencial → Copiar token** (aparece uma vez só).
3. **Conectar**: abra o Red, cole o endereço do painel (`https://red.SEU-DOMINIO`) e o token, toque em **Testar e conectar**. O app testa na hora e explica o erro em português (endereço, HTTPS, token revogado, servidor fora do ar).
4. **Widget**: segure a tela inicial → **Widgets** → **Red**. Ele entra largo (4×2); segure e arraste as bordas para deixá-lo compacto (2×2) ou mais alto.
   **Red com relógio** ocupa o lugar do relógio da tela inicial: data e hora grandes e o Red contando a manchete num balão, na largura toda. Entra com 4 linhas e encolhe até umas 3: com pouca altura, a hora diminui sozinha (de 125dp até 56dp) para o balão caber inteiro; com altura de sobra, ela fica em 125dp e a sobra se divide acima e abaixo da hora. A altura do balão é reservada para a manchete mais longa, para a hora não mudar de tamanho a cada edição. No launcher da Xiaomi, o widget antigo (340dp, sem encolher abaixo de 330dp) ocupava 5 linhas, com espaço vazio embaixo. O launcher ignora fontes do app dentro do widget: hora e data usam a fonte do sistema no peso 600, e a fala do balão é desenhada pelo app com a Baloo 2. Tocar na hora abre os alarmes; no Red, o app; no balão, a matéria.

Credencial perdida ou revogada: o app e o widget pedem reconexão e param de consultar até você colar um token novo em **Conexão**.

## Build

```
cd android
./gradlew testDebugUnitTest assembleDebug assembleRelease
```

Precisa de JDK 17+ e do Android SDK (`local.properties` aponta `sdk.dir`; nesta máquina, `C:/Users/FelipedosSantosGomes/AndroidDev`). O release é assinado com `android/assinatura/red-release.jks`, cuja senha está em `android/assinatura.properties`. Os dois ficam **fora do Git**: guarde uma cópia, porque atualizações do app no celular exigem a mesma chave. Sem esses arquivos, o `assembleRelease` gera um APK sem assinatura.

| Saída | Para quê |
|---|---|
| `app-release.apk` (`br.redzin.app`) | uso normal: só HTTPS |
| `app-debug.apk` (`br.redzin.app.dev`, nome "Red dev") | desenvolvimento: aceita também `http://10.0.2.2`, `localhost` e `127.0.0.1` para servidor local; instala ao lado do normal |

## Decisões

1. **Pilha**: Kotlin, Jetpack Compose + Material 3 (app), Glance (widget), WorkManager, OkHttp 5, kotlinx.serialization e DataStore Preferences. AGP 9.5.3 (Kotlin embutido, 2.5.0), Gradle 9.9.3, `compileSdk` 37, `targetSdk` 36. **Android mínimo: 8.0 (API 26)**: ícone adaptativo e `java.time` sem desugaring.
2. **Uma camada fala com o servidor** (`Api.kt`): URL, Bearer, `If-None-Match` e o mapeamento de status para mensagens. `Contrato.kt` valida o corpo: `versao_contrato` = 1, matérias não vazias e com IDs únicos, `manchete_id` presente na lista, `publicada_em` RFC 3339, links só `http(s)`. Campos desconhecidos são ignorados. Categoria ou status desconhecidos ganham rótulo neutro ("Notícia", sem selo).
3. **Cache = corpo exato + ETag, gravados numa única operação** do DataStore, e só depois de validar o JSON. `304` mantém o corpo e atualiza a hora da consulta. Falha de rede, `5xx` ou corpo inválido preservam a última edição válida (e o ETag dela). Se a conexão trocou durante a consulta, a resposta é descartada.
4. **`401` para tudo**: o app marca a conexão como recusada e não consulta mais (nem o WorkManager) até uma reconexão. A última edição continua legível no app; o widget pede reconexão.
5. **Trocar de servidor ou de token apaga a edição, o ETag e a recusa** da conexão anterior, na mesma gravação que salva a nova.
6. **Token** cifrado com AES-256-GCM e chave do Android Keystore (não exportável). O texto cifrado fica no DataStore. Backup e transferência entre aparelhos estão desligados para todo o app (`allowBackup=false` + `dataExtractionRules`). Nada é registrado em log. O token não entra no estado salvo da tela. O app normal só aceita HTTPS (`cleartextTrafficPermitted=false`) e não segue redirecionamentos (o Bearer não vai para outro lugar).
7. **Endereço**: o app guarda só a origem (`https://host[:porta]`); um link colado do painel (`/credenciais`) funciona.
8. **Uma consulta por vez**: app, botão Atualizar e WorkManager passam pelo mesmo `Mutex`. Quem chega com uma consulta em andamento espera ela terminar e não repete.
9. **Rede em segundo plano só com widget**: uma tarefa periódica única (`red-sincronizar`, `KEEP`) de 1 hora, só com rede, com backoff exponencial em falha passageira (até 3 tentativas). Duas instâncias do widget usam a mesma tarefa. Ao remover o último widget, ela e a da pose são canceladas. O app consulta sempre que volta para a frente (o `304` torna isso barato) e tem **Atualizar** e "puxar para atualizar".
10. **Roupa do Red é local** (`Periodo.kt`), pelo relógio e fuso do celular: **manhã 5h–12h** (café, "Bom dia!"), **dia 12h–19h** (fone, "Boa tarde!"), **noite 19h–5h** (pijama, "Boa noite!"), os mesmos horários de `arte/README.md`. O período é recalculado ao abrir o app, a cada redesenho do widget e, com widget instalado, por um `OneTimeWorkRequest` sem restrição de rede agendado para a próxima troca (+1 min). Mudança de fuso ou de hora (`TIMEZONE_CHANGED`, `TIME_SET`) redesenha e reagenda. A sessão do Glance fica aberta alguns segundos entre atualizações e só recompõe quando algo que ela lê muda: por isso toda troca sobe o contador `trocaDeRoupa`, lido pelo widget e pela tela do app (sem ele, a segunda troca de fuso seguida não mudava a roupa). Não há alarme exato nem serviço: em Doze, a troca pode atrasar até a próxima janela de manutenção do Android. A troca não consulta o servidor e não muda o ETag.
11. **Arte**: os 96 WebP originais de `arte/red3d/quadros/` e os 96 de `arte/dot3d/quadros/` entram no APK como `drawable-nodpi`, copiados no build por uma tarefa Gradle (não há cópia no Git; regerar a arte atualiza o app). O app anima a sequência do período em ordem a 12 fps (`quadros.json`), pausa fora da tela e mostra um quadro parado com "Remover animações" ligado. O widget usa um quadro estático por período: **`red_manha_05`** (vapor do café visível), **`red_normal_08`** (notas musicais dos dois lados) e **`red_noite_14`** (Zzz visível, olhos abertos); o Dot usa os mesmos números (`dot_manha_05`, `dot_normal_08`, `dot_noite_14`), fora da piscada dele. O ícone do app é o `red_normal_08` num ícone adaptativo; a prévia do seletor usa o `red_manha_05`.
12. **Widget como nuvem de fala**: o Red solto no papel de parede e a notícia numa nuvem opaca clara com contorno escuro, para ter contraste sobre papel de parede claro ou escuro. À noite o rabinho vira bolinhas de pensamento. Compacto (< 250 dp de largura): rosto + manchete (até 4 linhas) + selo Rumor. Largo: fala do Red (2 linhas, 3 se alto), manchete (2 linhas), fonte, categoria e Rumor; com altura ≥ 180 dp entra a saudação. Textos em `sp`, com limite de linhas; com fonte do sistema ≥ 130% o widget corta pela metade as linhas da manchete e da fala (e tira a saudação), para o selo Rumor nunca sumir. No compacto, o selo Rumor fica ao lado do rosto, fora da nuvem. As etiquetas ficam retas: o RemoteViews não gira views.
13. **Toque na manchete abre a matéria pelo ID.** Se a edição mudou e o ID não existe mais, o app abre a edição atual com "Essa matéria saiu da edição. Esta é a edição atual." Tocar no Red abre o app.
14. **Integração testada contra o servidor real**: em vez de uma edição falsa embutida, os testes no emulador usaram o binário `dist/red` (o mesmo do VPS) rodando no WSL com banco descartável. Nada foi publicado no painel pessoal.
15. **R8 nas duas variantes**: a `dev` também é otimizada (`isDebuggable = false`), para o teste no emulador passar pelo mesmo código encolhido do release. Os quadros são achados por nome (`getIdentifier`), então `res/raw/manter_quadros.xml` impede o encolhedor de removê-los. APK: cerca de 5 MB com os dois personagens (3,3 MB só com o Red).
16. **Personagem é escolha do aparelho** (`Personagem.kt`): Red (padrão) ou Dot, guardado no mesmo DataStore como `personagem`. Reconectar ou trocar de servidor apaga a edição, mas mantém o personagem. Ele entra no `Estado`, então trocar redesenha os widgets pelo mesmo caminho de uma edição nova. Por personagem mudam os quadros, a descrição para leitor de tela ("Dot de touca, com sono"), a cor da saudação no balão (laranja `#A8381B` ou rosa `#B0246E`) e o esquema de cores do app. Não mudam: o nome e o ícone do app, os nomes e as prévias dos widgets no seletor, que continuam do Red.

## Testes: o que rodou e onde

**JVM** (`./gradlew testDebugUnitTest`, 22 testes, todos passando):

| Arquivo | O que cobre |
|---|---|
| `ContratoTest` (5) | lê `testes/exemplo-edicao.json`; manchete por `manchete_id`, ordem publicada, rumor, edição vazia, corpos inválidos recusados |
| `RedTest` (9) | Bearer e gravação atômica; **200 → 304 → 200** com `If-None-Match`; erro de servidor, corpo inválido e servidor fora do ar mantêm a edição; 401 para de consultar; trocar de conexão apaga os dados; o personagem começa no Red e continua o escolhido depois de reconectar; mensagens em português; release só aceita HTTPS |
| `PeriodoTest` (8) | limites 5h/12h/19h (de 4:59:59 para 5:00 e assim por diante, mais meia-noite), troca de fuso, horário de verão de Nova York, próxima troca, quadros do Red e do Dot iguais aos das pastas da arte, personagem guardado ou padrão, datas "hoje/ontem" |

**Emulador** (Pixel 7, Android 16, APK `dev` com R8, contra o `dist/red` local no WSL):

- Primeira conexão: token curto, token recusado (401) e token válido. Edição vazia, depois uma edição com manchete na 2ª posição e rumor: manchete certa, outras na ordem publicada, selo Rumor, detalhe com resumo, categoria, fonte e link para a original.
- O servidor respondeu `304` nas consultas repetidas.
- Widget: prévia no seletor, entrada larga (4×2), redimensionado para compacto, toque abre a matéria certa. Com edição nova, o ID antigo abre a edição atual com o aviso.
- Fonte do sistema em 200%: o texto é cortado com reticências e o selo Rumor continua visível nos dois tamanhos.
- Dois widgets usam uma só tarefa de rede (`CONNECTIVITY`) e uma da pose. Com um removido, a tarefa continua; com o último removido, as duas somem (fica só a tarefa interna do Glance, sem rede).
- Em modo avião, troca de fuso para manhã (Atenas), dia (Tóquio) e noite (São Paulo): a roupa muda no app e nos widgets sem nenhuma consulta ao servidor. Cinco trocas seguidas mudam a roupa todas as vezes, com o app aberto ou fechado.
- App offline: aviso, edição salva, data de publicação separada da hora da última consulta.
- Quadros WebP animados nos três períodos (capturas sucessivas diferentes). Com "Remover animações", fica um quadro parado.
- Credencial revogada no servidor: app pede reconexão e mantém a edição, widget pede reconexão, nenhuma consulta nova chega ao servidor. Credencial nova reconecta.
- APK **release** (`br.redzin.app`) instalado: abre, recusa `http://` com a mensagem de HTTPS antes de ir à rede e o widget mostra "Toque para me conectar". A assinatura foi conferida com `apksigner verify`. O token de teste não aparece em nenhum dos dois APKs.

**Celular físico (Xiaomi, APK `dev`)**: o Dot apareceu certo no widget com relógio, à noite, com manchete e etiquetas. O widget ocupava 5 linhas e não encolhia; o ajuste de tamanho acima veio disso e **ainda não foi visto no aparelho**.

**Não testado**: a tela de escolha de personagem no app não foi conferida em emulador (a máquina onde entrou não tinha aceleração para emulador). Também não testados: o VPS real (o domínio `red.SEU-DOMINIO` ainda é um marcador e não há credencial do painel pessoal), HTTPS de ponta a ponta, celular físico, Doze real (só a lógica de agendamento) e consumo de bateria (nada foi medido).

## Limites conhecidos

- Em Doze, a troca de roupa e a consulta de hora em hora podem atrasar até a próxima janela de manutenção do Android.
- Enquanto o token está digitado no campo, o Compose expõe o texto aos serviços de acessibilidade (o `uiautomator` do emulador leu o valor), apesar do campo mostrar só pontos. Ele não é salvo no estado da tela e, depois de conectar, só existe cifrado.
- A ferramenta de build (JDK 21 e Android SDK) foi instalada em `C:/Users/FelipedosSantosGomes/AndroidDev`, com a licença do SDK aceita com a sua autorização. Na primeira execução do Gradle nesta máquina, foi preciso `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir=C:/Users/FelipedosSantosGomes/AndroidDev/tmp`, porque o Windows bloqueou o socket local na pasta temporária padrão.

## Capturas

Em [capturas/](capturas/), tiradas no emulador:

| | |
|---|---|
| Conexão | [primeira conexão](capturas/01_conexao.webp), [token recusado](capturas/02_token_recusado.webp), [só HTTPS no release](capturas/22_release_https.webp) |
| App | [edição vazia](capturas/03_edicao_vazia.webp), [início](capturas/04_inicio_edicao.webp), [detalhe](capturas/05_detalhe.webp), [matéria saiu da edição](capturas/11_materia_saiu.webp), [offline](capturas/15_app_offline.webp), [credencial revogada](capturas/19_app_recusado.webp), [noite](capturas/24_app_noite.webp) |
| Widget | [seletor](capturas/06_seletor.webp), [largo](capturas/07_widget_largo.webp), [compacto](capturas/08_widget_compacto.webp), [dois widgets](capturas/12_dois_widgets.webp), [manhã offline](capturas/13_manha_widget_offline.webp), [dia offline](capturas/14_dia_widget_offline.webp), [noite, release](capturas/23_widget_release_noite.webp), [fonte 200%](capturas/17_widget_fonte_2x.webp), [credencial revogada](capturas/20_widget_recusado.webp), [removidos](capturas/21_sem_widgets.webp) |
