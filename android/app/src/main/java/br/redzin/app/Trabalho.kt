package br.redzin.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.updateAll
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import java.time.Duration
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

private const val SINCRONIZAR = "red-sincronizar"
private const val POSE = "red-pose"

/** Sobe a cada troca de roupa (hora marcada ou fuso novo): telas e sessões abertas do widget releem o relógio. */
val trocaDeRoupa = MutableStateFlow(0)

/** Uma tarefa periódica de rede para todos os widgets (nome único + KEEP). */
fun agendarTrabalhos(ctx: Context) {
    val pedido = PeriodicWorkRequestBuilder<SincronizarWorker>(1, TimeUnit.HOURS)
        .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
        .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 10, TimeUnit.MINUTES)
        .build()
    WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(SINCRONIZAR, ExistingPeriodicWorkPolicy.KEEP, pedido)
    agendarPose(ctx, ZonedDateTime.now())
}

fun cancelarTrabalhos(ctx: Context) {
    WorkManager.getInstance(ctx).apply { cancelUniqueWork(SINCRONIZAR); cancelUniqueWork(POSE) }
}

/** Redesenho local na próxima troca de roupa. Sem rede nem alarme exato: o Android pode atrasar em Doze. */
private fun agendarPose(ctx: Context, agora: ZonedDateTime?) {
    val pedido = OneTimeWorkRequestBuilder<TrocarPoseWorker>()
    if (agora != null) pedido.setInitialDelay(Duration.between(agora, Periodo.proximaTroca(agora)).plusMinutes(1))
    WorkManager.getInstance(ctx).enqueueUniqueWork(POSE, ExistingWorkPolicy.REPLACE, pedido.build())
}

class SincronizarWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val r = applicationContext.red.atualizar()
        RedWidget().updateAll(applicationContext)
        // só vale tentar de novo quando a falha é passageira; 401 e formato inválido esperam ação humana
        val passageira = r is Consulta.Falha && (r.motivo == Motivo.REDE || r.motivo == Motivo.SERVIDOR)
        return if (passageira && runAttemptCount < 3) Result.retry() else Result.success()
    }
}

class TrocarPoseWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        trocaDeRoupa.update { it + 1 }
        if (GlanceAppWidgetManager(applicationContext).getGlanceIds(RedWidget::class.java).isEmpty()) return Result.success()
        RedWidget().updateAll(applicationContext) // sem sessão aberta, o widget recompõe do zero
        agendarPose(applicationContext, ZonedDateTime.now())
        return Result.success()
    }
}

/** Fuso ou hora mudou: redesenha já e reagenda a próxima troca. */
class MudancaDeHora : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        trocaDeRoupa.update { it + 1 }
        agendarPose(ctx, null)
    }
}
