package br.redzin.app

import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

sealed interface Consulta {
    /** 200 já validado contra o contrato. */
    data class Nova(val corpo: String, val etag: String?, val edicao: Edicao?) : Consulta
    data object NaoMudou : Consulta
    /** 401: credencial ausente, inválida ou revogada. */
    data object Recusada : Consulta
    data class Falha(val motivo: Motivo, val texto: String) : Consulta
}

enum class Motivo { REDE, SERVIDOR, SEM_API, FORMATO }

/** Única dependência do servidor: tudo o que fala HTTP está aqui. */
class ApiRed(
    private val cliente: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .followRedirects(false) // nunca reenviar o Bearer para outro lugar
        .build(),
) {
    fun consultar(servidor: HttpUrl, token: String, etag: String?): Consulta {
        val pedido = Request.Builder()
            .url(servidor.newBuilder().encodedPath("/api/v1/edicao").build())
            .header("Authorization", "Bearer $token")
            .apply { if (etag != null) header("If-None-Match", etag) }
            .build()
        return try {
            cliente.newCall(pedido).execute().use { r ->
                when (r.code) {
                    200 -> {
                        val corpo = r.body.string()
                        val edicao = try {
                            lerEdicao(corpo)
                        } catch (e: RuntimeException) {
                            return Consulta.Falha(Motivo.FORMATO, "O servidor respondeu num formato que este app não entende.")
                        }
                        Consulta.Nova(corpo, r.header("ETag"), edicao)
                    }
                    304 -> Consulta.NaoMudou
                    401 -> Consulta.Recusada
                    404 -> Consulta.Falha(Motivo.SEM_API, "Esse endereço respondeu, mas não tem a API do Red. Use o mesmo endereço do painel.")
                    else -> Consulta.Falha(Motivo.SERVIDOR, "O servidor do Red está com problema agora (HTTP ${r.code}). Tente mais tarde.")
                }
            }
        } catch (e: UnknownHostException) {
            Consulta.Falha(Motivo.REDE, "Não encontrei esse endereço. Confira o domínio e a internet do celular.")
        } catch (e: SSLException) {
            Consulta.Falha(Motivo.REDE, "O certificado HTTPS desse endereço não é válido.")
        } catch (e: IOException) {
            Consulta.Falha(Motivo.REDE, "Sem resposta do servidor. Confira a internet ou se o Red está no ar.")
        }
    }
}

private val LOCAIS = setOf("10.0.2.2", "localhost", "127.0.0.1")

/** Endereço digitado → origem (esquema, host, porta). Só HTTPS; http só para servidor local na variante dev. */
fun normalizarServidor(texto: String, permitirHttpLocal: Boolean): HttpUrl? {
    val t = texto.trim().let { if ("://" in it) it else "https://$it" }
    val url = t.toHttpUrlOrNull() ?: return null
    if (url.scheme != "https" && !(permitirHttpLocal && url.host in LOCAIS)) return null
    return url.newBuilder().username("").password("").encodedPath("/").query(null).fragment(null).build()
}

val FORMATO_TOKEN = Regex("^redl_[0-9a-f]{64}$")
