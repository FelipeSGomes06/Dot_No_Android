# Product

<!-- impeccable:product-schema 1 -->

## Platform

android

## Users

O dono do projeto, no próprio celular, e amigos com conta própria. O dono é o administrador do servidor: cria uma conta para cada amigo, e o editor (ou Dot) do amigo publica só para ela. Cada celular lê só a conta da credencial dele, e por isso cada leitor recebe notícias personalizadas, escritas para ele pelo nome ("Norris fechou a sexta na frente, Felipe."). Abrir para o público em geral continua em aberto.

O leitor olha a tela inicial do celular ao longo do dia. O trabalho dele é saber, num relance, o que aconteceu de importante nos assuntos que acompanha, e abrir a matéria quando quiser o resto.

## Product Purpose

O Red escolhe, escreve e publica notícias de IA (incluindo as fofocas do mundo da IA), hardware e F1. O app e o widget Android mostram a edição publicada. O widget com relógio foi pensado para ocupar o lugar do relógio padrão da tela inicial: hora e data de um lado, o Red contando a manchete do outro.

Sucesso: o leitor troca o widget de relógio do celular pelo do Red e fica sabendo das notícias sem abrir nada.

## Positioning

O Red é um personagem que conta as notícias, não um feed de manchetes. Ele escolhe o que importa, fala do jeito dele e cumprimenta conforme a hora do dia. A personalidade é parte do produto.

## Operating Context

- A edição é escrita e publicada num painel web privado, operado pelo Dot (automação) ou pelo editor. O painel é ferramenta interna e fica fora do escopo de design.
- O app só lê `GET /api/v1/edicao` (contrato em `docs/CONTRATO_ANDROID.md`). O widget atualiza de hora em hora, só com rede, e redesenha sozinho quando a edição guardada muda.
- O personagem é escolha do aparelho: o Red é o padrão; o Dot é a opção para um amigo que usa o app também. Os dois têm as mesmas roupas e horários.
- O Red troca de roupa pelo relógio do celular: manhã 5h–12h ("Bom dia!", café), dia 12h–19h ("Boa tarde!", fone), noite 19h–5h ("Boa noite!", pijama).
- Tocar na manchete abre a matéria; tocar no Red abre o app; tocar na hora abre os alarmes do celular.

## Capabilities and Constraints

- Só leitura: o app nunca publica nem edita. Só HTTPS no release, token de leitura por aparelho cifrado no Keystore, sem backup.
- Android 8.0 (API 26) ou mais novo. Kotlin, Compose (app) e Glance (widgets).
- Limites do widget (RemoteViews): sem desfoque de fundo, sem girar views, sem animação contínua, sem sombra suave arbitrária em views. Dá para usar imagens, formas desenhadas (cantos, contorno, sombra deslocada em camadas), texto, transparência e layouts XML (TextClock para a hora, que se atualiza sozinha).
- O widget usa um quadro parado do Red por período; a animação existe só dentro do app.
- Fontes da Apple (SF Pro e família) não podem ser embarcadas no Android pela licença. Fonte personalizada dentro de widget ainda não foi testada nos aparelhos-alvo (o de teste é um Xiaomi POCO com Android 14).
- Cada conta guarda só as 10 últimas publicações, para o banco não crescer sem limite.
- Em aberto: abertura ao público em geral (distribuição, cadastro sem o dono criar a conta).

## Brand Commitments

- Nome: Red. O personagem e a arte 3D já existem e foram aprovados (`arte/red3d/`, `arte/README.md`).
- Voz: português do Brasil, próxima, fala com o leitor pelo nome e cumprimenta pela hora do dia.
- O Red aparece solto no papel de parede, sem fundo, contando a notícia num balão de fala.

## Evidence on Hand

- 96 quadros WebP do Red em `arte/red3d/quadros/` (manhã, normal, noite).
- Edição real de exemplo: `testes/exemplo-edicao.json`.
- Capturas em `docs/capturas/`.
- Não há leitores além do dono, depoimentos, métricas ou imprensa. Nada disso deve ser inventado.

## Product Principles

1. O Red conta, não lista: cada tela mostra o personagem falando, nunca um card de notícia genérico.
2. Legível num relance: a manchete e a hora se leem em um segundo na tela inicial, sobre qualquer papel de parede.
3. Hora e data têm que ser tão confiáveis quanto as do relógio do sistema, porque o widget o substitui.
4. Só lê e não vaza: nenhum dado ou credencial sai do aparelho além da consulta da edição.
5. Pronto para crescer: hoje fala com um leitor só, mas nada deve impedir abrir para o público depois.

## Accessibility & Inclusion

Textos em `sp` com limite de linhas; com fonte do sistema a partir de 130%, o widget reduz linhas para o selo Rumor não sumir. O Red tem descrição para leitor de tela em cada período. O app respeita "Remover animações".
