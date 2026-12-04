package br.redzin.app

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.time.Instant

// Contrato v1 de GET /api/v1/edicao (docs/CONTRATO_ANDROID.md).

@Serializable
private class Resposta(@SerialName("versao_contrato") val versaoContrato: Int, val edicao: Edicao?)

@Serializable
data class Edicao(
    val id: String,
    val revisao: Int,
    @SerialName("publicada_em") val publicadaEm: String,
    @SerialName("manchete_id") val mancheteId: String,
    val materias: List<Materia>,
) {
    val manchete: Materia get() = materias.first { it.id == mancheteId }
    val outras: List<Materia> get() = materias.filter { it.id != mancheteId }
    val publicada: Instant get() = Instant.parse(publicadaEm)
    fun materia(id: String): Materia? = materias.find { it.id == id }
}

@Serializable
data class Materia(
    val id: String,
    val titulo: String,
    val chamada: String,
    val resumo: String,
    val categoria: String,
    val status: String,
    val fonte: Fonte,
) {
    val rumor: Boolean get() = status == "rumor"
    // categoria desconhecida ganha rótulo neutro, como pede o contrato
    val rotuloCategoria: String get() = when (categoria) {
        "ia" -> "IA"
        "hardware" -> "Hardware"
        "f1" -> "F1"
        else -> "Notícia"
    }
}

@Serializable
data class Fonte(val nome: String, val url: String)

private val json = Json { ignoreUnknownKeys = true }

/** Lê o corpo 200. `null` = nada publicado ainda. Lança exceção se o corpo fugir do contrato v1. */
fun lerEdicao(corpo: String): Edicao? {
    val r = json.decodeFromString<Resposta>(corpo)
    require(r.versaoContrato == 1) { "versao_contrato ${r.versaoContrato}" }
    val e = r.edicao ?: return null
    e.publicada
    require(e.materias.isNotEmpty()) { "edição sem matérias" }
    require(e.materias.map { it.id }.toSet().size == e.materias.size) { "IDs repetidos" }
    require(e.materias.any { it.id == e.mancheteId }) { "manchete fora da lista" }
    // o app só abre links web; qualquer outro esquema seria um intent arbitrário
    require(e.materias.all { it.fonte.url.startsWith("https://") || it.fonte.url.startsWith("http://") }) { "URL da fonte" }
    return e
}
