package br.redzin.app

import androidx.annotation.DrawableRes
import java.time.LocalTime
import java.time.ZonedDateTime

/**
 * Pose do Red pelo relógio e fuso do celular. Horários iniciais (os mesmos de arte/README.md):
 * manhã 5h–12h, dia 12h–19h, noite 19h–5h.
 * `quadros` = fps × duração de arte/red3d/quadros.json (12 fps).
 */
enum class Periodo(
    val pasta: String,
    val quadros: Int,
    val saudacao: String,
    val descricao: String,
    /** Quadro estático do widget, escolhido por ser legível em tamanho pequeno. */
    @DrawableRes val quadroWidget: Int,
) {
    MANHA("manha", 30, "Bom dia!", "Red de manhã, com café", R.drawable.red_manha_05),
    DIA("normal", 30, "Boa tarde!", "Red ouvindo música", R.drawable.red_normal_08),
    NOITE("noite", 36, "Boa noite!", "Red de pijama, com sono", R.drawable.red_noite_14);

    companion object {
        private val TROCAS = listOf(5, 12, 19)

        fun de(hora: LocalTime): Periodo = when {
            hora.hour < 5 -> NOITE
            hora.hour < 12 -> MANHA
            hora.hour < 19 -> DIA
            else -> NOITE
        }

        fun agora(): Periodo = de(LocalTime.now())

        /** Próximo instante de troca de roupa, no fuso de `agora`. */
        fun proximaTroca(agora: ZonedDateTime): ZonedDateTime {
            val hoje = agora.toLocalDate()
            return TROCAS.map { hoje.atTime(it, 0).atZone(agora.zone) }.firstOrNull { it.isAfter(agora) }
                ?: hoje.plusDays(1).atTime(TROCAS.first(), 0).atZone(agora.zone)
        }
    }
}
