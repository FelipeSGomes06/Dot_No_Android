package br.redzin.app

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import androidx.datastore.core.okio.OkioStorage
import androidx.datastore.preferences.core.PreferencesSerializer
import okio.FileSystem
import okio.Path.Companion.toOkioPath
import org.junit.rules.TemporaryFolder
import java.io.File
import java.net.InetAddress

class RedTest {
    @get:Rule val pasta = TemporaryFolder()
    private val servidor = MockWebServer()
    private val escopo = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private val real = File("../../testes/exemplo-edicao.json").readText()
    private val outra = real.replace("ed_45b699576584b057", "ed_0000000000000002").replace("Demo: laboratório", "Nova: laboratório")
    private val token = "redl_" + "a".repeat(64)
    private lateinit var red: Red
    private lateinit var endereco: String

    private object CofreFalso : Cofre {
        override fun fechar(texto: String) = texto.reversed()
        override fun abrir(cifrado: String) = cifrado.reversed()
    }

    @Before fun subir() {
        servidor.start(InetAddress.getByName("127.0.0.1"), 0)
        endereco = "http://127.0.0.1:${servidor.port}"
        // Okio: no Windows o File.renameTo do armazenamento padrão não sobrescreve (no Android sobrescreve)
        val dados = PreferenceDataStoreFactory.create(OkioStorage(FileSystem.SYSTEM, PreferencesSerializer) { File(pasta.root, "red.preferences_pb").toOkioPath() }, scope = escopo)
        red = Red(dados, ApiRed(), CofreFalso, permitirHttpLocal = true, agora = { 1000L })
    }

    @After fun descer() {
        servidor.close()
        escopo.cancel()
    }

    private fun ok(corpo: String, etag: String) = MockResponse.Builder().code(200).addHeader("ETag", etag).body(corpo).build()
    private fun codigo(c: Int) = MockResponse.Builder().code(c).build()

    private fun conectar() = runBlocking {
        servidor.enqueue(ok(real, "\"v1\""))
        assertNull(red.conectar(endereco, token))
        servidor.takeRequest()
    }

    @Test fun conexaoEnviaBearerEGuardaEdicaoEETagJuntos() = runBlocking {
        servidor.enqueue(ok(real, "\"v1\""))
        assertNull(red.conectar("$endereco/credenciais", "  $token "))
        val pedido = servidor.takeRequest()
        assertEquals("/api/v1/edicao", pedido.url.encodedPath)
        assertEquals("Bearer $token", pedido.headers["Authorization"])
        assertNull(pedido.headers["If-None-Match"])
        val e = red.estado.first()
        assertTrue(e.conectado)
        assertEquals("ed_45b699576584b057", e.edicao!!.id)
        assertEquals(1000L, e.consultadaEm)
    }

    @Test fun revalida200Para304Para200() = runBlocking {
        conectar()
        servidor.enqueue(MockResponse.Builder().code(304).addHeader("ETag", "\"v1\"").build())
        assertEquals(Consulta.NaoMudou, red.atualizar())
        assertEquals("\"v1\"", servidor.takeRequest().headers["If-None-Match"])
        assertEquals("ed_45b699576584b057", red.estado.first().edicao!!.id)

        servidor.enqueue(ok(outra, "\"v2\""))
        assertTrue(red.atualizar() is Consulta.Nova)
        assertEquals("\"v1\"", servidor.takeRequest().headers["If-None-Match"])
        assertEquals("ed_0000000000000002", red.estado.first().edicao!!.id)

        servidor.enqueue(MockResponse.Builder().code(304).build())
        red.atualizar()
        assertEquals("\"v2\"", servidor.takeRequest().headers["If-None-Match"]) // ETag trocou junto com o corpo
    }

    @Test fun falhaDeRedeOuCorpoInvalidoPreservaAUltimaEdicao() = runBlocking {
        conectar()
        servidor.enqueue(codigo(503))
        assertTrue(red.atualizar() is Consulta.Falha)
        servidor.enqueue(ok("<html>oops</html>", "\"lixo\""))
        assertEquals(Motivo.FORMATO, (red.atualizar() as Consulta.Falha).motivo)
        val e = red.estado.first()
        assertEquals("ed_45b699576584b057", e.edicao!!.id)
        assertNotNull(e.falha)
        // o ETag do corpo inválido não foi guardado
        servidor.takeRequest(); servidor.takeRequest()
        servidor.enqueue(MockResponse.Builder().code(304).build())
        red.atualizar()
        assertEquals("\"v1\"", servidor.takeRequest().headers["If-None-Match"])
        assertNull(red.estado.first().falha)
    }

    @Test fun servidorForaDoArSemRedePreservaEdicao() = runBlocking {
        conectar()
        servidor.close()
        val r = red.atualizar() as Consulta.Falha
        assertEquals(Motivo.REDE, r.motivo)
        assertEquals("ed_45b699576584b057", red.estado.first().edicao!!.id)
    }

    @Test fun credencialRevogadaPedeReconexaoENaoInsiste() = runBlocking {
        conectar()
        servidor.enqueue(codigo(401))
        assertEquals(Consulta.Recusada, red.atualizar())
        assertEquals(2, servidor.requestCount)
        assertEquals(Consulta.Recusada, red.atualizar())
        assertEquals(Consulta.Recusada, red.atualizar())
        assertEquals(2, servidor.requestCount) // nenhuma tentativa nova
        val e = red.estado.first()
        assertTrue(e.recusada)
        assertNotNull(e.edicao) // a última edição continua legível
    }

    @Test fun trocarDeConexaoLimpaEdicaoETagERecusa() = runBlocking {
        conectar()
        servidor.enqueue(codigo(401))
        red.atualizar()
        servidor.enqueue(ok("""{"versao_contrato":1,"edicao":null}""", "\"vazia\""))
        assertNull(red.conectar(endereco, "redl_" + "b".repeat(64)))
        servidor.takeRequest() // o 401
        assertNull(servidor.takeRequest().headers["If-None-Match"]) // conexão nova não herda validador
        val e = red.estado.first()
        assertFalse(e.recusada)
        assertTrue(e.temCorpo)
        assertNull(e.edicao)
        servidor.enqueue(MockResponse.Builder().code(304).build())
        red.atualizar()
        assertEquals("\"vazia\"", servidor.takeRequest().headers["If-None-Match"])
    }

    @Test fun personagemComecaNoRedEFicaAoReconectar() = runBlocking {
        assertEquals(Personagem.RED, red.estado.first().personagem)
        red.escolherPersonagem(Personagem.DOT)
        assertEquals(Personagem.DOT, red.estado.first().personagem)
        conectar()
        servidor.enqueue(ok(real, "\"v1\""))
        assertNull(red.conectar(endereco, "redl_" + "b".repeat(64))) // conexão nova apaga a edição, não o personagem
        val e = red.estado.first()
        assertEquals(Personagem.DOT, e.personagem)
        assertTrue(e.conectado)
        red.escolherPersonagem(Personagem.RED)
        assertEquals(Personagem.RED, red.estado.first().personagem)
    }

    @Test fun mensagensDeConexaoEmPortugues() = runBlocking {
        assertTrue(red.conectar("http://red.exemplo.com", token)!!.contains("HTTPS"))
        assertTrue(red.conectar("não é url", token)!!.contains("Endereço inválido"))
        assertTrue(red.conectar(endereco, "redl_123")!!.contains("token"))
        servidor.enqueue(codigo(401))
        assertTrue(red.conectar(endereco, token)!!.contains("revogado"))
        servidor.enqueue(codigo(404))
        assertTrue(red.conectar(endereco, token)!!.contains("API do Red"))
        assertFalse(red.estado.first().conectado)
    }

    @Test fun releaseSoAceitaHttps() {
        assertNull(normalizarServidor("http://10.0.2.2:8787", permitirHttpLocal = false))
        assertEquals("https://red.exemplo.com.br/", normalizarServidor("red.exemplo.com.br/credenciais?x=1", false).toString())
        assertEquals("http://10.0.2.2:8787/", normalizarServidor("http://10.0.2.2:8787", true).toString())
        assertNull(normalizarServidor("http://red.exemplo.com.br", true))
    }
}
