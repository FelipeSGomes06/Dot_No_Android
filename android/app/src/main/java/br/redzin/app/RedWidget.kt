package br.redzin.app

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Paint
import android.graphics.text.LineBreaker
import android.provider.AlarmClock
import android.text.Layout
import android.text.SpannableString
import android.text.Spanned
import android.text.StaticLayout
import android.text.TextPaint
import android.text.TextUtils
import android.text.style.ForegroundColorSpan
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.DpSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.res.ResourcesCompat
import androidx.core.graphics.applyCanvas
import androidx.core.graphics.createBitmap
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.LocalContext
import androidx.glance.LocalSize
import androidx.glance.action.ActionParameters
import androidx.glance.action.actionParametersOf
import androidx.glance.action.clickable
import androidx.glance.action.actionStartActivity
import androidx.glance.appwidget.AndroidRemoteViews
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver
import androidx.glance.appwidget.LocalAppWidgetOptions
import androidx.glance.appwidget.SizeMode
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

open class RedWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = RedWidget()

    override fun onUpdate(context: Context, appWidgetManager: android.appwidget.AppWidgetManager, appWidgetIds: IntArray) {
        super.onUpdate(context, appWidgetManager, appWidgetIds)
        agendarTrabalhos(context)
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        if (!temWidget(context)) cancelarTrabalhos(context) // saiu o último widget, dos dois tipos
    }
}

class RedRelogioReceiver : RedWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = RedRelogio()
}

open class RedWidget : GlanceAppWidget() {
    open val relogio = false
    override val sizeMode: SizeMode = SizeMode.Responsive(setOf(COMPACTO, COMPACTO_ALTO, LARGO, LARGO_ALTO))

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val red = context.red
        val inicial = red.estado.first()
        provideContent {
            val estado by red.estado.collectAsState(inicial)
            // a sessão do Glance fica aberta entre atualizações e só recompõe com estado novo:
            // ler a troca de roupa aqui faz o relógio ser relido quando a hora ou o fuso mudam
            trocaDeRoupa.collectAsState().value
            if (relogio) ConteudoRelogio(estado, Periodo.agora()) else Conteudo(estado, Periodo.agora()) // sem consultar o servidor
        }
    }
}

/** Feito para ocupar o lugar do relógio padrão da tela inicial: data e hora grandes, e o Red contando a manchete embaixo. */
class RedRelogio : RedWidget() {
    override val relogio = true
    override val sizeMode: SizeMode = SizeMode.Single // o layout se ajusta à célula sozinho (autoSize da hora)
}

/** O que o Red diz quando ainda não há manchete para contar. */
private fun aviso(e: Estado, m: Materia?): String? = when {
    !e.conectado -> "Toque para me conectar ao seu painel."
    e.recusada -> "Perdi o acesso ao painel. Toque para reconectar."
    !e.temCorpo -> "Ainda estou buscando a primeira edição."
    m == null -> "Ainda não publiquei nenhuma edição."
    else -> null
}

@Composable
private fun Conteudo(e: Estado, periodo: Periodo) {
    val largo = LocalSize.current.width >= LARGO.width
    val alto = LocalSize.current.height >= (if (largo) LARGO_ALTO else COMPACTO_ALTO).height
    val m = e.edicao?.manchete?.takeIf { !e.recusada }
    val aviso = aviso(e, m)
    val abrir = if (m != null) actionStartActivity<MainActivity>(actionParametersOf(MATERIA to m.id))
    else actionStartActivity<MainActivity>()
    val noite = periodo == Periodo.NOITE
    val quem = e.personagem
    // texto ampliado: menos linhas, para o selo de rumor (última linha da nuvem) nunca ser cortado
    val grande = LocalContext.current.resources.configuration.fontScale >= 1.3f

    val rosto = @Composable { tamanho: Int ->
        Image(
            ImageProvider(quem.quadroWidget(periodo)),
            contentDescription = quem.descricao(periodo),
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
            if (alto && !grande) Text(periodo.saudacao, style = TextStyle(color = ColorProvider(Color(quem.corSaudacao)), fontSize = 12.sp, fontWeight = FontWeight.Bold), maxLines = 1)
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

/**
 * Widget com relógio, em layout/relogio.xml: o TextClock se atualiza sozinho.
 * Aqui entram o quadro do personagem, a fala (desenhada, por causa da fonte) e os toques.
 */
@Composable
private fun ConteudoRelogio(e: Estado, periodo: Periodo) {
    val ctx = LocalContext.current
    // largura real da célula em retrato; sem ela, a da prévia aprovada
    val largura = LocalAppWidgetOptions.current.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).takeIf { it > 0 } ?: 328
    val m = e.edicao?.manchete?.takeIf { !e.recusada }
    val aviso = aviso(e, m)
    val noite = periodo == Periodo.NOITE
    val quem = e.personagem
    val fala = SpannableString("${periodo.saudacao} ${aviso ?: m!!.titulo}").apply {
        setSpan(ForegroundColorSpan(quem.corSaudacao.toInt()), 0, periodo.saudacao.length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
    }
    val imutavel = PendingIntent.FLAG_IMMUTABLE
    val app = Intent(ctx, MainActivity::class.java)
    val rv = RemoteViews(ctx.packageName, R.layout.relogio).apply {
        setImageViewResource(R.id.red, quem.quadroWidget(periodo))
        setContentDescription(R.id.red, quem.descricao(periodo))
        setImageViewResource(R.id.rabo, if (noite) R.drawable.pensamento_red else R.drawable.rabo_red)
        setViewVisibility(R.id.rabo_sombra, if (noite) View.GONE else View.VISIBLE) // as bolinhas já trazem a sombra
        val materia = m.takeIf { aviso == null }
        // o balão tem 36dp de recuo para o Red e 16 + 19dp de folga por dentro (o 19 inclui a sombra)
        val larguraFala = ((largura - 71) * ctx.resources.displayMetrics.density).toInt()
        setViewVisibility(R.id.titulo, View.GONE)
        setViewVisibility(R.id.fala, View.VISIBLE)
        setImageViewBitmap(R.id.fala, desenharFala(ctx, larguraFala, fala, materia))
        setContentDescription(R.id.fala, if (materia == null) fala else "$fala. ${materia.fonte.nome}, ${materia.rotuloCategoria}" + if (materia.rumor) ", rumor" else "")
        val alarmes = PendingIntent.getActivity(ctx, 1, Intent(AlarmClock.ACTION_SHOW_ALARMS), imutavel)
        setOnClickPendingIntent(R.id.data, alarmes)
        setOnClickPendingIntent(R.id.hora, alarmes)
        setOnClickPendingIntent(R.id.red, PendingIntent.getActivity(ctx, 2, app, imutavel))
        // ação própria: não se confunde com o toque no Red, e UPDATE_CURRENT troca a matéria a cada edição
        val abrir = Intent(app).setAction("$EXTRA_MATERIA.abrir").putExtra(EXTRA_MATERIA, m?.id)
        setOnClickPendingIntent(R.id.balao, PendingIntent.getActivity(ctx, 3, abrir, imutavel or PendingIntent.FLAG_UPDATE_CURRENT))
    }
    AndroidRemoteViews(rv, GlanceModifier.fillMaxSize())
}

/**
 * Fala do balão desenhada aqui, com a Baloo 2: o launcher infla o widget num contexto restrito,
 * que ignora as fontes do app (android:fontFamily="@font/..." cai na fonte do sistema).
 * Medidas da prévia aprovada: título 17sp em até 3 linhas e, com manchete, o rodapé com a fonte
 * e as etiquetas de papel (as mesmas de drawable/etiqueta*.xml). Larguras e alturas em px.
 */
private fun desenharFala(ctx: Context, largura: Int, fala: CharSequence, m: Materia?): Bitmap {
    val dm = ctx.resources.displayMetrics
    fun dp(v: Float) = v * dm.density
    fun tinta(fonte: Int, sp: Float, cor: Long) = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = ResourcesCompat.getFont(ctx, fonte)
        textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, dm)
        color = cor.toInt()
    }
    fun altura(p: TextPaint) = p.fontMetrics.run { descent - ascent } // a Baloo enxuta tem linha de 1,15 em
    val pTitulo = tinta(R.font.baloo2_negrito, 17f, 0xFF1F1A17)
    fun montar(w: Int) = StaticLayout.Builder.obtain(fala, 0, fala.length, pTitulo, w)
        .setMaxLines(3).setEllipsize(TextUtils.TruncateAt.END).setIncludePad(false)
        .setBreakStrategy(LineBreaker.BREAK_STRATEGY_HIGH_QUALITY) // constante copiada na compilação: vale no API 26
        .setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE)
        .build()
    // como o text-wrap: pretty da prévia: estreita a caixa até a última linha não ficar com uma palavra só,
    // sem ganhar linha nem cortar texto (desiste depois de tirar um quarto da largura)
    fun solta(l: StaticLayout) = l.lineCount > 1 && l.getEllipsisCount(l.lineCount - 1) == 0 &&
        ' ' !in fala.subSequence(l.getLineStart(l.lineCount - 1), l.getLineEnd(l.lineCount - 1)).trim()
    var titulo = montar(largura)
    var w = largura
    while (solta(titulo) && w > largura * 3 / 4) {
        w -= dp(2f).toInt()
        val t = montar(w)
        if (t.lineCount != titulo.lineCount || t.getEllipsisCount(t.lineCount - 1) > 0) break
        titulo = t
    }
    // sem rodapé, os 2dp que a sombra da etiqueta ocuparia completam a folga de baixo do balão
    if (m == null) return createBitmap(largura, titulo.height + dp(2f).toInt()).applyCanvas { titulo.draw(this) }

    val pFonte = tinta(R.font.baloo2_seminegrito, 12.5f, 0xFF5A4E47)
    val pEtiqueta = tinta(R.font.baloo2_negrito, 10.5f, 0xFF1F1A17)
    // etiqueta: contorno de 1dp + folga de 7dp nos lados (2 + 3 em cima e embaixo), mais 2dp de sombra dura
    val altEtiqueta = dp(5f) + altura(pEtiqueta) + dp(8f)
    val linha = maxOf(altura(pFonte), altEtiqueta)
    val topo = titulo.height + dp(8f)
    return createBitmap(largura, kotlin.math.ceil(topo + linha).toInt()).applyCanvas {
        titulo.draw(this)
        var direita = largura.toFloat()
        val y = topo + (linha - altEtiqueta) / 2
        for ((texto, fundo) in listOfNotNull(m.rotuloCategoria to R.drawable.etiqueta, ("Rumor" to R.drawable.etiqueta_rumor).takeIf { m.rumor }).asReversed()) {
            val esquerda = direita - pEtiqueta.measureText(texto) - dp(18f)
            ResourcesCompat.getDrawable(ctx.resources, fundo, null)!!.apply { setBounds(esquerda.toInt(), y.toInt(), direita.toInt(), (y + altEtiqueta).toInt()) }.draw(this)
            drawText(texto, esquerda + dp(8f), y + dp(5f) - pEtiqueta.fontMetrics.ascent, pEtiqueta)
            direita = esquerda - dp(6f) // 6dp entre etiquetas
        }
        val nome = TextUtils.ellipsize(m.fonte.nome, pFonte, direita - dp(2f), TextUtils.TruncateAt.END) // 8dp até a etiqueta
        drawText(nome, 0, nome.length, 0f, topo + (linha - altura(pFonte)) / 2 - pFonte.fontMetrics.ascent, pFonte)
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
