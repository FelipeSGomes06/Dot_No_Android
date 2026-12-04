package br.redzin.app

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.SizeMode
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.ContentScale
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import kotlinx.coroutines.flow.first

/** Extra do intent que abre a matéria tocada no widget. */
const val EXTRA_MATERIA = "materia_id"
private val MATERIA = ActionParameters.Key<String>(EXTRA_MATERIA)

private val COMPACTO = DpSize(110.dp, 110.dp)
private val COMPACTO_ALTO = DpSize(110.dp, 200.dp)
private val LARGO = DpSize(250.dp, 110.dp)
private val LARGO_ALTO = DpSize(250.dp, 180.dp)

// A nuvem é opaca e clara: o texto mantém contraste sobre qualquer papel de parede.
private val TINTA = ColorProvider(Color(0xFF1F1A17))
private val TINTA_SUAVE = ColorProvider(Color(0xFF5A4E47))
private val LARANJA = ColorProvider(Color(0xFFA8381B))

class RedWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget = RedWidget()

    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        agendarTrabalhos(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        cancelarTrabalhos(context) // saiu o último widget
    }
}

class RedWidget : GlanceAppWidget() {
    override val sizeMode = SizeMode.Responsive(setOf(COMPACTO, COMPACTO_ALTO, LARGO, LARGO_ALTO))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val red = context.red
        val inicial = red.estado.first()
        provideContent {
            val estado by red.estado.collectAsState(inicial)
            // a sessão do Glance fica aberta entre atualizações e só recompõe com estado novo:
            // ler a troca de roupa aqui faz o relógio ser relido quando a hora ou o fuso mudam
            trocaDeRoupa.collectAsState().value
            Conteudo(estado, Periodo.agora()) // sem consultar o servidor
        }
    }
}

@Composable
private fun Conteudo(e: Estado, periodo: Periodo) {
    val largo = LocalSize.current.width >= LARGO.width
    val alto = LocalSize.current.height >= (if (largo) LARGO_ALTO else COMPACTO_ALTO).height
    val m = e.edicao?.manchete?.takeIf { !e.recusada }
    val aviso = when {
        !e.conectado -> "Toque para me conectar ao seu painel."
        e.recusada -> "Perdi o acesso ao painel. Toque para reconectar."
        !e.temCorpo -> "Ainda estou buscando a primeira edição."
        m == null -> "Ainda não publiquei nenhuma edição."
        else -> null
    }
    val abrir = if (m != null) actionStartActivity<MainActivity>(actionParametersOf(MATERIA to m.id))
    else actionStartActivity<MainActivity>()
    val noite = periodo == Periodo.NOITE
    // texto ampliado: menos linhas, para o selo de rumor (última linha da nuvem) nunca ser cortado
    val grande = LocalContext.current.resources.configuration.fontScale >= 1.3f

    val rosto = @Composable { tamanho: Int ->
        Image(
            ImageProvider(periodo.quadroWidget),
            contentDescription = periodo.descricao,
            modifier = GlanceModifier.size(tamanho.dp).clickable(actionStartActivity<MainActivity>()),
            contentScale = ContentScale.Fit,
        )
    }
    // padding do Glance fica dentro do fundo; o espaço do rabinho vem da caixa de fora
    val nuvem = @Composable { fora: GlanceModifier, dentro: GlanceModifier ->
        Box(fora) { Column(dentro.background(ImageProvider(R.drawable.nuvem)).padding(horizontal = 12.dp, vertical = 8.dp).clickable(abrir)) {
            if (aviso != null) {
                Text(aviso, style = TextStyle(color = TINTA, fontSize = 14.sp, fontWeight = FontWeight.Bold), maxLines = 4)
                return@Column
            }
            m!!
            if (!largo) {
                // compacto: só a manchete; o selo fica ao lado do rosto
                Text(m.titulo, style = TextStyle(color = TINTA, fontSize = 14.sp, fontWeight = FontWeight.Bold), maxLines = (if (alto) 4 else 2) / (if (grande) 2 else 1))
                return@Column
            }
            if (alto && !grande) Text(periodo.saudacao, style = TextStyle(color = LARANJA, fontSize = 12.sp, fontWeight = FontWeight.Bold), maxLines = 1)
            val linhasFala = when { alto -> if (grande) 1 else 3; grande -> 0; else -> 2 }
            if (linhasFala > 0) Text(m.chamada, style = TextStyle(color = TINTA_SUAVE, fontSize = 12.sp), maxLines = linhasFala)
            Text(m.titulo, style = TextStyle(color = TINTA, fontSize = 14.sp, fontWeight = FontWeight.Bold), maxLines = if (grande && !alto) 1 else 2)
            Spacer(GlanceModifier.height(4.dp))
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(m.fonte.nome, style = TextStyle(color = TINTA_SUAVE, fontSize = 11.sp), maxLines = 1, modifier = GlanceModifier.defaultWeight())
                Etiqueta(m.rotuloCategoria, R.drawable.etiqueta)
                if (m.rumor) Etiqueta("Rumor", R.drawable.etiqueta_rumor)
            }
        } }
    }

    if (largo) {
        Row(GlanceModifier.fillMaxSize().padding(4.dp), verticalAlignment = Alignment.CenterVertically) {
            rosto(if (alto) 104 else 84)
            Box(GlanceModifier.defaultWeight(), contentAlignment = Alignment.CenterStart) {
                nuvem(GlanceModifier.fillMaxWidth().padding(start = 12.dp), GlanceModifier.fillMaxWidth())
                Image(ImageProvider(if (noite) R.drawable.pensamento_esquerda else R.drawable.rabo_esquerda), null, GlanceModifier.width(14.dp).height(16.dp))
            }
        }
    } else {
        Column(GlanceModifier.fillMaxSize().padding(4.dp)) {
            Row(GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                rosto(if (alto) 80 else 48) // compacto: o rosto vem antes de tudo
                Spacer(GlanceModifier.defaultWeight())
                if (m?.rumor == true) Etiqueta("Rumor", R.drawable.etiqueta_rumor)
            }
            Box(GlanceModifier.fillMaxWidth(), contentAlignment = Alignment.TopStart) {
                nuvem(GlanceModifier.fillMaxWidth().padding(top = 12.dp), GlanceModifier.fillMaxWidth())
                // padding do Glance conta dentro do tamanho: o recuo do rabinho é um Spacer
                Row {
                    Spacer(GlanceModifier.width(if (alto) 30.dp else 20.dp))
                    Image(ImageProvider(if (noite) R.drawable.pensamento_cima else R.drawable.rabo_cima), null, GlanceModifier.width(16.dp).height(14.dp))
                }
            }
        }
    }
}

/** Etiqueta de papel recortado (o RemoteViews não gira views, então ela fica reta, com sombra dura). */
@Composable
private fun Etiqueta(texto: String, fundo: Int) {
    Spacer(GlanceModifier.width(4.dp))
    Text(
        texto,
        style = TextStyle(color = TINTA, fontSize = 10.sp, fontWeight = FontWeight.Bold),
        maxLines = 1,
        modifier = GlanceModifier.background(ImageProvider(fundo)).padding(start = 6.dp, end = 8.dp, top = 2.dp, bottom = 4.dp),
    )
}
