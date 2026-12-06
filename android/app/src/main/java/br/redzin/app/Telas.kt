@file:OptIn(ExperimentalMaterial3Api::class)

package br.redzin.app

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.BitmapFactory
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.TextObfuscationMode
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Duration
import java.time.Instant
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit

private const val FPS = 12 // arte/red3d/quadros.json e arte/dot3d/quadros.json

// o Scaffold já desconta a barra de status
private val SEM_INSETS = WindowInsets(0, 0, 0, 0)

@Composable
fun App(red: Red, pedido: MutableState<String?>) {
    val estado by red.estado.collectAsStateWithLifecycle(initialValue = null)
    val e = estado ?: return
    var aberta by rememberSaveable { mutableStateOf<String?>(null) }
    var reconectar by rememberSaveable { mutableStateOf(false) }
    var atualizando by remember { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val escopo = rememberCoroutineScope()
    val periodo = periodoAtual()
    val personagem = e.personagem
    val escolher: (Personagem) -> Unit = { escopo.launch { red.escolherPersonagem(it) } }

    fun atualizar(manual: Boolean) = escopo.launch {
        atualizando = manual
        val r = red.atualizar()
        atualizando = false
        if (manual) when (r) {
            is Consulta.Nova -> snackbar.showSnackbar("Edição atualizada.")
            Consulta.NaoMudou -> snackbar.showSnackbar("Nada novo por enquanto.")
            is Consulta.Falha -> snackbar.showSnackbar(r.texto)
            else -> {}
        }
    }

    // consulta toda vez que o app volta para a frente; o 304 deixa isso barato
    LifecycleEventEffect(Lifecycle.Event.ON_START) { if (e.conectado) atualizar(manual = false) }

    LaunchedEffect(pedido.value, e.edicao) {
        val id = pedido.value ?: return@LaunchedEffect
        pedido.value = null
        if (e.edicao?.materia(id) != null) aberta = id
        else if (e.conectado) {
            aberta = null
            // fora deste efeito: zerar `pedido` acima o reinicia e cancelaria o aviso
            escopo.launch { snackbar.showSnackbar("Essa matéria saiu da edição. Esta é a edição atual.") }
        }
    }

    val materia = aberta?.let { e.edicao?.materia(it) }
    // as cores seguem o personagem: laranja com o Red, rosa com o Dot
    MaterialTheme(colorScheme = esquemaDeCores(personagem, isSystemInDarkTheme())) { Scaffold(snackbarHost = { SnackbarHost(snackbar) }) { margens ->
        when {
            !e.conectado || reconectar -> TelaConexao(red, personagem, periodo, margens, escolher, voltar = if (e.conectado) ({ reconectar = false }) else null) {
                reconectar = false
                aberta = null
            }
            materia != null -> {
                BackHandler { aberta = null }
                TelaMateria(materia, margens, voltar = { aberta = null }, erro = { escopo.launch { snackbar.showSnackbar(it) } })
            }
            else -> TelaInicio(e, periodo, margens, atualizando, escolher, atualizar = { atualizar(manual = true) }, abrir = { aberta = it }, reconectar = { reconectar = true })
        }
    } }
}

/** Período do relógio; recalculado ao voltar para o app e na hora da troca enquanto ele estiver aberto. */
@Composable
private fun periodoAtual(): Periodo {
    var periodo by remember { mutableStateOf(Periodo.agora()) }
    val ciclo = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(Unit) {
        ciclo.repeatOnLifecycle(Lifecycle.State.STARTED) {
            trocaDeRoupa.collectLatest { // fuso mudou com o app aberto: refaz a conta
                while (true) {
                    periodo = Periodo.agora()
                    val agora = ZonedDateTime.now()
                    delay(Duration.between(agora, Periodo.proximaTroca(agora)).toMillis() + 1000)
                }
            }
        }
    }
    return periodo
}

/** Anima os quadros WebP originais em ordem. Para fora da tela e respeita "remover animações". */
@Composable
fun PersonagemAnimado(personagem: Personagem, periodo: Periodo, modifier: Modifier = Modifier) {
    val ctx = LocalContext.current
    val ids = remember(personagem, periodo) {
        IntArray(periodo.quadros) { ctx.resources.getIdentifier(personagem.quadro(periodo, it), "drawable", ctx.packageName) }
    }
    val animar = remember { Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f }
    val quadros by produceState<List<ImageBitmap>?>(null, ids, animar) {
        value = if (animar) withContext(Dispatchers.Default) { ids.map { BitmapFactory.decodeResource(ctx.resources, it).asImageBitmap() } } else null
    }
    var i by remember(personagem, periodo) { mutableIntStateOf(0) }
    val ciclo = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(quadros) {
        val n = quadros?.size ?: return@LaunchedEffect
        ciclo.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                delay(1000L / FPS)
                i = (i + 1) % n
            }
        }
    }
    val q = quadros
    if (q == null) Image(painterResource(ids[0]), personagem.descricao(periodo), modifier)
    else Image(q[i], personagem.descricao(periodo), modifier)
}

/** Red ou Dot, lado a lado; a escolha vale na hora para o app e os widgets. */
@Composable
private fun EscolhaPersonagem(atual: Personagem, periodo: Periodo, escolher: (Personagem) -> Unit, tamanho: Int = 88) {
    Row(Modifier.fillMaxWidth().selectableGroup(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        for (p in Personagem.entries) {
            val escolhido = p == atual
            val forma = MaterialTheme.shapes.large
            Surface(
                shape = forma,
                color = if (escolhido) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                border = if (escolhido) BorderStroke(2.dp, MaterialTheme.colorScheme.primary) else null,
                modifier = Modifier.weight(1f).clip(forma).selectable(selected = escolhido, role = Role.RadioButton, onClick = { escolher(p) }),
            ) {
                Column(Modifier.padding(vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Image(painterResource(p.quadroWidget(periodo)), contentDescription = null, modifier = Modifier.size(tamanho.dp))
                    Text(p.nome, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun TelaInicio(
    e: Estado,
    periodo: Periodo,
    margens: PaddingValues,
    atualizando: Boolean,
    escolher: (Personagem) -> Unit,
    atualizar: () -> Unit,
    abrir: (String) -> Unit,
    reconectar: () -> Unit,
) {
    Column(Modifier.fillMaxSize().padding(margens)) {
        TopAppBar(
            windowInsets = SEM_INSETS,
            title = { Text(e.personagem.nome) },
            actions = {
                TextButton(onClick = atualizar, enabled = !atualizando) { Text("Atualizar") }
                TextButton(onClick = reconectar) { Text("Conexão") }
            },
        )
        PullToRefreshBox(isRefreshing = atualizando, onRefresh = atualizar, modifier = Modifier.fillMaxSize()) {
            val ed = e.edicao
            LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                item {
                    Cabecalho(e.personagem, periodo, escolher, ed?.manchete?.chamada ?: when {
                        !e.temCorpo -> "Ainda não consegui buscar a edição."
                        else -> "Ainda não publiquei nenhuma edição. Quando eu publicar, ela aparece aqui e no widget."
                    })
                }
                if (e.recusada) item {
                    Aviso("O painel recusou o token deste celular (revogado ou inválido). Crie outro em Credenciais e reconecte.", "Reconectar", reconectar)
                } else if (e.falha != null) item {
                    Aviso(if (e.temCorpo) "Sem conexão agora. Mostrando a última edição salva." else e.falha, "Tentar de novo", atualizar)
                }
                if (ed != null) {
                    item { Rotulo("Destaque do ${e.personagem.nome}") }
                    item { CartaoMateria(ed.manchete, destaque = true) { abrir(ed.manchete.id) } }
                    if (ed.outras.isNotEmpty()) item { Rotulo("Outras matérias") }
                    items(ed.outras, key = { it.id }) { m -> CartaoMateria(m, destaque = false) { abrir(m.id) } }
                    item {
                        Text(
                            "Edição publicada ${quando(ed.publicada)}" + (e.consultadaEm?.let { " · Última consulta ${quando(Instant.ofEpochMilli(it))}" } ?: ""),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                } else if (e.consultadaEm != null) item {
                    Text("Última consulta ${quando(Instant.ofEpochMilli(e.consultadaEm))}", style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}

@Composable
private fun Cabecalho(personagem: Personagem, periodo: Periodo, escolher: (Personagem) -> Unit, fala: String) {
    var escolhendo by rememberSaveable { mutableStateOf(false) }
    if (escolhendo) AlertDialog(
        onDismissRequest = { escolhendo = false },
        confirmButton = { TextButton(onClick = { escolhendo = false }) { Text("Pronto") } },
        title = { Text("Quem conta as notícias?") },
        text = { EscolhaPersonagem(personagem, periodo, escolher) },
    )
    Row(verticalAlignment = Alignment.CenterVertically) {
        // tocar no personagem abre a troca (também dá para trocar em Conexão)
        PersonagemAnimado(personagem, periodo, Modifier.size(132.dp).clickable(onClickLabel = "Trocar personagem") { escolhendo = true })
        Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.weight(1f)) {
            Column(Modifier.padding(14.dp)) {
                Text(periodo.saudacao, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onPrimaryContainer)
                Text(fala, style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.onPrimaryContainer)
            }
        }
    }
}

@Composable
private fun Rotulo(texto: String) {
    Text(texto, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.semantics { heading() })
}

@Composable
private fun Aviso(texto: String, acao: String, onClick: () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)) {
        Column(Modifier.padding(14.dp)) {
            Text(texto, color = MaterialTheme.colorScheme.onErrorContainer)
            TextButton(onClick = onClick) { Text(acao) }
        }
    }
}

@Composable
private fun Selos(m: Materia) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Selo(m.rotuloCategoria, MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.colorScheme.onSurfaceVariant)
        if (m.rumor) Selo("Rumor", MaterialTheme.colorScheme.tertiaryContainer, MaterialTheme.colorScheme.onTertiaryContainer)
    }
}

@Composable
private fun Selo(texto: String, fundo: androidx.compose.ui.graphics.Color, tinta: androidx.compose.ui.graphics.Color) {
    Surface(color = fundo, shape = MaterialTheme.shapes.small) {
        Text(texto, color = tinta, style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
    }
}

@Composable
private fun CartaoMateria(m: Materia, destaque: Boolean, onClick: () -> Unit) {
    Card(onClick = onClick, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Selos(m)
            Text(m.titulo, style = if (destaque) MaterialTheme.typography.titleLarge else MaterialTheme.typography.titleMedium)
            Text(m.fonte.nome, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun TelaMateria(m: Materia, margens: PaddingValues, voltar: () -> Unit, erro: (String) -> Unit) {
    val ctx = LocalContext.current
    Column(Modifier.fillMaxSize().padding(margens)) {
        TopAppBar(windowInsets = SEM_INSETS, title = { Text(m.rotuloCategoria) }, navigationIcon = { TextButton(onClick = voltar) { Text("Voltar") } })
        Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Selos(m)
            Text(m.titulo, style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
            Text("“${m.chamada}”", style = MaterialTheme.typography.bodyLarge, fontStyle = FontStyle.Italic, color = MaterialTheme.colorScheme.primary)
            Text(m.resumo, style = MaterialTheme.typography.bodyLarge)
            Text("Fonte: ${m.fonte.nome}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Button(onClick = {
                try {
                    ctx.startActivity(Intent(Intent.ACTION_VIEW, m.fonte.url.toUri()))
                } catch (_: ActivityNotFoundException) {
                    erro("Nenhum navegador instalado para abrir o link.")
                }
            }) { Text("Abrir matéria original") }
        }
    }
}

@Composable
private fun TelaConexao(red: Red, personagem: Personagem, periodo: Periodo, margens: PaddingValues, escolher: (Personagem) -> Unit, voltar: (() -> Unit)?, conectado: () -> Unit) {
    var endereco by rememberSaveable { mutableStateOf("") }
    val token = remember { TextFieldState() } // fora do estado salvo: o token não vai para o Bundle
    var mostrar by remember { mutableStateOf(false) }
    var erro by remember { mutableStateOf<String?>(null) }
    var testando by remember { mutableStateOf(false) }
    val escopo = rememberCoroutineScope()
    voltar?.let { BackHandler(onBack = it) }

    Column(
        Modifier.fillMaxSize().padding(margens).imePadding().verticalScroll(rememberScrollState()).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        PersonagemAnimado(personagem, periodo, Modifier.size(140.dp).align(Alignment.CenterHorizontally))
        Text("Quem conta as notícias?", style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
        EscolhaPersonagem(personagem, periodo, escolher, tamanho = 64)
        Text("${periodo.saudacao} Vamos me conectar ao seu painel.", style = MaterialTheme.typography.headlineSmall, modifier = Modifier.semantics { heading() })
        Text("1. No painel, abra Credenciais, dê um nome a este celular e toque em Criar credencial.\n2. Copie o token (ele aparece uma vez só).\n3. Cole aqui o endereço do painel e o token.")
        OutlinedTextField(
            endereco, { endereco = it; erro = null },
            label = { Text("Endereço do painel") },
            placeholder = { Text("https://red.seudominio.com.br") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Next),
            modifier = Modifier.fillMaxWidth(),
        )
        OutlinedSecureTextField(
            state = token,
            label = { Text("Token de leitura (redl_…)") },
            textObfuscationMode = if (mostrar) TextObfuscationMode.Visible else TextObfuscationMode.RevealLastTyped,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            trailingIcon = { TextButton(onClick = { mostrar = !mostrar }) { Text(if (mostrar) "Ocultar" else "Mostrar") } },
            modifier = Modifier.fillMaxWidth(),
        )
        if (VARIANTE_DEV) Text("Variante dev: aceita http://10.0.2.2:8787 para o servidor local do emulador.", style = MaterialTheme.typography.bodySmall)
        erro?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Button(enabled = !testando && endereco.isNotBlank() && token.text.isNotBlank(), onClick = {
                escopo.launch {
                    testando = true
                    erro = red.conectar(endereco, token.text.toString())
                    testando = false
                    if (erro == null) conectado()
                }
            }) { Text("Testar e conectar") }
            if (testando) CircularProgressIndicator(Modifier.size(24.dp))
            voltar?.let { OutlinedButton(onClick = it) { Text("Cancelar") } }
        }
        Spacer(Modifier.height(24.dp))
    }
}

private val HORA = DateTimeFormatter.ofPattern("HH:mm")
private val DIA = DateTimeFormatter.ofPattern("dd/MM")

/** "hoje às 18:42", "ontem às 09:10" ou "em 03/12 às 18:00", no fuso do celular. */
fun quando(instante: Instant, agora: ZonedDateTime = ZonedDateTime.now()): String {
    val z = instante.atZone(agora.zone)
    return when (ChronoUnit.DAYS.between(z.toLocalDate(), agora.toLocalDate())) {
        0L -> "hoje às ${HORA.format(z)}"
        1L -> "ontem às ${HORA.format(z)}"
        else -> "em ${DIA.format(z)} às ${HORA.format(z)}"
    }
}
