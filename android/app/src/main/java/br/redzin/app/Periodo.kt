package br.redzin.app

import java.time.LocalTime
import java.time.ZonedDateTime

/**
 * Pose do personagem pelo relógio e fuso do celular. Horários iniciais (os mesmos de arte/README.md):
 * manhã 5h–12h, dia 12h–19h, noite 19h–5h.
 * `quadros` = fps × duração de arte/<personagem>3d/quadros.json (12 fps, igual para o Red e o Dot).
 * Quadro do widget e descrição para leitor de tela dependem do personagem: [Personagem].
 */
enum class Periodo(
    val pasta: String,
    val quadros: Int,
    val saudacao: String,
) {
    MANHA("manha", 30, "Bom dia!"),
    DIA("normal", 30, "Boa tarde!"),
    NOITE("noite", 36, "Boa noite!");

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
