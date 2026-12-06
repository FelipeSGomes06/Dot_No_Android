package br.redzin.app

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** Guarda o token cifrado. Em produção é o Android Keystore ([CofreKeystore]). */
interface Cofre {
    fun fechar(texto: String): String
    fun abrir(cifrado: String): String?
}

data class Estado(
    val conectado: Boolean,
    val servidor: String?,
    /** Já recebeu algum 200 desta conexão (mesmo que `edicao` seja null). */
    val temCorpo: Boolean,
    val edicao: Edicao?,
    val consultadaEm: Long?,
    val recusada: Boolean,
    /** Última falha de consulta, se a mais recente não deu certo. */
    val falha: String?,
    /** Quem conta as notícias neste celular (Red, se nunca foi escolhido). */
    val personagem: Personagem = Personagem.RED,
)

private val SERVIDOR = stringPreferencesKey("servidor")
private val TOKEN = stringPreferencesKey("token_cifrado")
private val CORPO = stringPreferencesKey("corpo")
private val ETAG = stringPreferencesKey("etag")
private val CONSULTADA_EM = longPreferencesKey("consultada_em")
private val RECUSADA = booleanPreferencesKey("recusada")
private val FALHA = stringPreferencesKey("falha")
private val PERSONAGEM = stringPreferencesKey("personagem")

class Red(
    private val dados: DataStore<Preferences>,
    private val api: ApiRed,
    private val cofre: Cofre,
    private val permitirHttpLocal: Boolean,
    private val agora: () -> Long = System::currentTimeMillis,
) {
    // uma consulta por vez no processo: app, widget e WorkManager passam por aqui
    private val trava = Mutex()

    val estado: Flow<Estado> = dados.data.map { p ->
        Estado(
            conectado = p[SERVIDOR] != null && p[TOKEN] != null,
            servidor = p[SERVIDOR],
            temCorpo = p[CORPO] != null,
            edicao = p[CORPO]?.let { runCatching { lerEdicao(it) }.getOrNull() },
            consultadaEm = p[CONSULTADA_EM],
            recusada = p[RECUSADA] == true,
            falha = p[FALHA],
            personagem = Personagem.de(p[PERSONAGEM]),
        )
    }

    /** Troca quem conta as notícias. É escolha do aparelho: reconectar não mexe nela. */
    suspend fun escolherPersonagem(personagem: Personagem) {
        dados.edit { it[PERSONAGEM] = personagem.id }
    }

    /** Revalida a edição guardada. `null` se não há conexão ou se outra consulta acabou de rodar. */
    suspend fun atualizar(): Consulta? {
        if (!trava.tryLock()) {
            trava.withLock {} // espera a consulta em andamento em vez de repetir
            return null
        }
        try {
            val p = dados.data.first()
            val servidor = p[SERVIDOR]?.toHttpUrlOrNull() ?: return null
            val cifrado = p[TOKEN] ?: return null
            if (p[RECUSADA] == true) return Consulta.Recusada // não insiste: espera reconexão
            val token = cofre.abrir(cifrado)
            val r = if (token == null) Consulta.Recusada // chave do Keystore perdida
            else withContext(Dispatchers.IO) { api.consultar(servidor, token, p[ETAG].takeIf { p[CORPO] != null }) }
            dados.edit { q ->
                if (q[SERVIDOR] != p[SERVIDOR] || q[TOKEN] != cifrado) return@edit // trocou de conexão no meio
                when (r) {
                    is Consulta.Nova -> {
                        q[CORPO] = r.corpo
                        if (r.etag != null) q[ETAG] = r.etag else q.remove(ETAG)
                        q[CONSULTADA_EM] = agora()
                        q.remove(FALHA)
                    }
                    Consulta.NaoMudou -> {
                        q[CONSULTADA_EM] = agora()
                        q.remove(FALHA)
                    }
                    Consulta.Recusada -> q[RECUSADA] = true
                    is Consulta.Falha -> q[FALHA] = r.texto // corpo e ETag anteriores ficam
                }
            }
            return r
        } finally {
            trava.unlock()
        }
    }

    /** Testa e grava uma conexão nova. Devolve a mensagem de erro em pt-BR, ou null se conectou. */
    suspend fun conectar(endereco: String, tokenDigitado: String): String? {
        val token = tokenDigitado.trim()
        val servidor = normalizarServidor(endereco, permitirHttpLocal)
            ?: return if (endereco.trim().startsWith("http://")) "O app só conecta por HTTPS. Use https:// no começo do endereço."
            else "Endereço inválido. Use o endereço do painel, por exemplo https://red.seudominio.com.br"
        if (!FORMATO_TOKEN.matches(token)) {
            return "Esse token não parece completo. Ele começa com redl_ e tem 69 caracteres; copie de novo no painel."
        }
        val r = trava.withLock { withContext(Dispatchers.IO) { api.consultar(servidor, token, null) } }
        return when (r) {
            is Consulta.Nova -> {
                val cifrado = cofre.fechar(token)
                // conexão nova: nada da anterior (edição, ETag, recusa) sobrevive; o personagem fica
                dados.edit {
                    val personagem = it[PERSONAGEM]
                    it.clear()
                    if (personagem != null) it[PERSONAGEM] = personagem
                    it[SERVIDOR] = servidor.toString()
                    it[TOKEN] = cifrado
                    it[CORPO] = r.corpo
                    if (r.etag != null) it[ETAG] = r.etag
                    it[CONSULTADA_EM] = agora()
                }
                null
            }
            Consulta.Recusada -> "O painel recusou este token: ele foi revogado ou copiado errado. No painel, abra Credenciais → Criar credencial e cole o token novo aqui."
            is Consulta.Falha -> r.texto
            Consulta.NaoMudou -> "Resposta inesperada do servidor (304 sem ETag enviado)."
        }
    }
}
