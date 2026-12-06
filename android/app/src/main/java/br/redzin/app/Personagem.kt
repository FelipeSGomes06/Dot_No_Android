package br.redzin.app

import androidx.annotation.DrawableRes

/**
 * Quem conta as notícias neste celular. O Red é o padrão; o Dot é a opção para quem preferir.
 * Os dois têm os mesmos períodos, roupas e quantidades de quadros (arte/<id>3d/quadros.json),
 * e o widget usa o mesmo quadro parado por período: manhã 05 (vapor do café), dia 08 (notas dos
 * dois lados) e noite 14 (Zzz visível).
 */
enum class Personagem(
    val id: String,
    val nome: String,
    /** Cor da saudação no balão do widget; passa de 4.5:1 sobre o papel claro (#FFFDF7). */
    val corSaudacao: Long,
    @DrawableRes private val manha: Int,
    @DrawableRes private val dia: Int,
    @DrawableRes private val noite: Int,
    private val roupaDeDormir: String,
) {
    RED("red", "Red", 0xFFA8381B, R.drawable.red_manha_05, R.drawable.red_normal_08, R.drawable.red_noite_14, "de pijama"),
    DOT("dot", "Dot", 0xFFB0246E, R.drawable.dot_manha_05, R.drawable.dot_normal_08, R.drawable.dot_noite_14, "de touca");

    @DrawableRes
    fun quadroWidget(periodo: Periodo): Int = when (periodo) {
        Periodo.MANHA -> manha
        Periodo.DIA -> dia
        Periodo.NOITE -> noite
    }

    /** Nome do drawable do quadro `i` da animação do período, como sai de arte/gerar_quadros.py. */
    fun quadro(periodo: Periodo, i: Int) = "${id}_${periodo.pasta}_${i.toString().padStart(2, '0')}"

    /** Descrição para leitor de tela. */
    fun descricao(periodo: Periodo) = when (periodo) {
        Periodo.MANHA -> "$nome de manhã, com café"
        Periodo.DIA -> "$nome ouvindo música"
        Periodo.NOITE -> "$nome $roupaDeDormir, com sono"
    }

    companion object {
        /** Valor guardado no aparelho; sem valor (ou um desconhecido), é o Red. */
        fun de(id: String?): Personagem = entries.firstOrNull { it.id == id } ?: RED
    }
}
