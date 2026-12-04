package br.redzin.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class ContratoTest {
    // JSON real capturado do servidor no teste ponta a ponta (testes/e2e.py)
    private val real = File("../../testes/exemplo-edicao.json").readText()

    @Test fun leAEdicaoRealDoServidor() {
        val e = lerEdicao(real)!!
        assertEquals("ed_45b699576584b057", e.id)
        assertEquals("2026-12-03T21:00:23Z", e.publicada.toString())
        assertEquals("mat_0000000000000001", e.manchete.id)
        assertEquals(listOf("mat_0000000000000001", "mat_0000000000000002"), e.materias.map { it.id })
        assertTrue(e.manchete.rumor)
        assertEquals("IA", e.manchete.rotuloCategoria)
        assertEquals(listOf("mat_0000000000000002"), e.outras.map { it.id })
    }

    @Test fun edicaoVaziaNaoEErro() {
        assertNull(lerEdicao("""{"versao_contrato":1,"edicao":null}"""))
    }

    @Test fun mancheteNaoPrecisaSerAPrimeiraEOrdemEditorialSeMantem() {
        val e = lerEdicao(real.replace("\"manchete_id\":\"mat_0000000000000001\"", "\"manchete_id\":\"mat_0000000000000002\""))!!
        assertEquals("mat_0000000000000002", e.manchete.id)
        assertEquals(listOf("mat_0000000000000001"), e.outras.map { it.id })
    }

    @Test fun ignoraCamposNovosERotulaCategoriaDesconhecida() {
        val e = lerEdicao(real.replace("\"categoria\":\"f1\"", "\"categoria\":\"games\",\"novo\":{\"x\":1}").replace("{\"versao_contrato\":1,", "{\"versao_contrato\":1,\"extra\":true,"))!!
        assertEquals("Notícia", e.materias[1].rotuloCategoria)
        assertEquals(false, e.materias[1].rumor)
    }

    @Test fun recusaCorposForaDoContrato() {
        val ruins = listOf(
            real.replace("\"versao_contrato\":1", "\"versao_contrato\":2"),
            real.replace("\"manchete_id\":\"mat_0000000000000001\"", "\"manchete_id\":\"mat_ffffffffffffffff\""),
            real.replace("https://example.com/x", "javascript:alert(1)"),
            real.replace("2026-12-03T21:00:23Z", "ontem"),
            real.replace("\"titulo\":\"Demo: equipe fictícia confirma assoalho novo\",", ""),
            """{"versao_contrato":1,"edicao":{"id":"ed_1","revisao":1,"publicada_em":"2026-12-03T21:00:23Z","manchete_id":"x","materias":[]}}""",
            "<html>502 Bad Gateway</html>",
        )
        for (c in ruins) assertTrue(c.take(60), runCatching { lerEdicao(c) }.isFailure)
    }
}
