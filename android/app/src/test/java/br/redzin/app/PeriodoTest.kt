package br.redzin.app

import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.File
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime

class PeriodoTest {
    private fun h(t: String) = Periodo.de(LocalTime.parse(t))

    @Test fun limitesDosHorarios() {
        assertEquals(Periodo.NOITE, h("00:00"))
        assertEquals(Periodo.NOITE, h("04:59:59"))
        assertEquals(Periodo.MANHA, h("05:00"))
        assertEquals(Periodo.MANHA, h("11:59:59"))
        assertEquals(Periodo.DIA, h("12:00"))
        assertEquals(Periodo.DIA, h("18:59:59"))
        assertEquals(Periodo.NOITE, h("19:00"))
        assertEquals(Periodo.NOITE, h("23:59"))
    }

    @Test fun mesmoInstanteEmFusosDiferentes() {
        val instante = Instant.parse("2026-12-04T10:30:00Z")
        assertEquals(Periodo.MANHA, Periodo.de(instante.atZone(ZoneId.of("America/Sao_Paulo")).toLocalTime())) // 07:30
        assertEquals(Periodo.NOITE, Periodo.de(instante.atZone(ZoneId.of("Asia/Tokyo")).toLocalTime())) // 19:30
        assertEquals(Periodo.MANHA, Periodo.de(instante.atZone(ZoneId.of("Europe/Lisbon")).toLocalTime())) // 10:30
    }

    @Test fun proximaTroca() {
        val sp = ZoneId.of("America/Sao_Paulo")
        fun t(s: String) = ZonedDateTime.of(java.time.LocalDateTime.parse(s), sp)
        assertEquals(t("2026-12-04T05:00"), Periodo.proximaTroca(t("2026-12-04T04:59")))
        assertEquals(t("2026-12-04T12:00"), Periodo.proximaTroca(t("2026-12-04T05:00")))
        assertEquals(t("2026-12-04T19:00"), Periodo.proximaTroca(t("2026-12-04T18:59:59")))
        assertEquals(t("2026-12-05T05:00"), Periodo.proximaTroca(t("2026-12-04T19:00")))
        assertEquals(t("2026-12-05T05:00"), Periodo.proximaTroca(t("2026-12-04T23:30")))
    }

    @Test fun proximaTrocaRespeitaHorarioDeVerao() {
        // Nova York adianta o relógio em 08/03/2026 às 02:00; a troca das 05:00 segue às 05:00 locais
        val ny = ZoneId.of("America/New_York")
        val antes = ZonedDateTime.of(2026, 3, 8, 1, 30, 0, 0, ny)
        val troca = Periodo.proximaTroca(antes)
        assertEquals(LocalTime.of(5, 0), troca.toLocalTime())
        assertEquals(java.time.Duration.ofMinutes(150), java.time.Duration.between(antes, troca)) // 3h30 de relógio, 2h30 reais
    }

    @Test fun mudarDeFusoRecalculaPoseETroca() {
        val instante = Instant.parse("2026-12-04T21:30:00Z") // 18:30 em São Paulo
        val sp = instante.atZone(ZoneId.of("America/Sao_Paulo"))
        val lisboa = instante.atZone(ZoneId.of("Europe/Lisbon")) // 21:30
        assertEquals(Periodo.DIA, Periodo.de(sp.toLocalTime()))
        assertEquals(Periodo.NOITE, Periodo.de(lisboa.toLocalTime()))
        assertEquals(Instant.parse("2026-12-04T22:00:00Z"), Periodo.proximaTroca(sp).toInstant())
        assertEquals(Instant.parse("2026-12-05T05:00:00Z"), Periodo.proximaTroca(lisboa).toInstant())
    }

    @Test fun quadrosEmpacotadosBatemComAArte() {
        for (quem in Personagem.entries) for (p in Periodo.entries) {
            val nomes = File("../../arte/${quem.id}3d/quadros/${p.pasta}").list()!!.filter { it.endsWith(".webp") }.sorted()
            assertEquals("${quem.name} ${p.name}", (0 until p.quadros).map { quem.quadro(p, it) + ".webp" }, nomes)
        }
    }

    @Test fun personagemGuardadoOuPadrao() {
        assertEquals(Personagem.RED, Personagem.de(null))
        assertEquals(Personagem.RED, Personagem.de("azul")) // valor desconhecido não quebra o app
        assertEquals(Personagem.DOT, Personagem.de("dot"))
        assertEquals("Red de pijama, com sono", Personagem.RED.descricao(Periodo.NOITE))
        assertEquals("Dot de touca, com sono", Personagem.DOT.descricao(Periodo.NOITE))
        assertEquals("dot_manha_05", Personagem.DOT.quadro(Periodo.MANHA, 5))
    }

    @Test fun datasRelativas() {
        val agora = ZonedDateTime.of(2026, 12, 4, 9, 0, 0, 0, ZoneId.of("America/Sao_Paulo"))
        assertEquals("hoje às 08:42", quando(Instant.parse("2026-12-04T11:42:00Z"), agora))
        assertEquals("ontem às 18:00", quando(Instant.parse("2026-12-03T21:00:23Z"), agora))
        assertEquals("em 01/12 às 18:00", quando(Instant.parse("2026-12-01T21:00:00Z"), agora))
    }
}
