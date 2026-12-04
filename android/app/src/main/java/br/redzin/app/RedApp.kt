package br.redzin.app

import android.app.Application
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.glance.appwidget.updateAll
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.launch
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class RedApp : Application() {
    val red by lazy {
        Red(
            dados = PreferenceDataStoreFactory.create { preferencesDataStoreFile("red") },
            api = ApiRed(),
            cofre = CofreKeystore,
            permitirHttpLocal = VARIANTE_DEV,
        )
    }

    override fun onCreate() {
        super.onCreate()
        // qualquer mudança na edição guardada (consulta, 304, conexão nova) redesenha os widgets
        MainScope().launch { red.estado.distinctUntilChanged().drop(1).collect { RedWidget().updateAll(this@RedApp) } }
    }
}

val Context.red: Red get() = (applicationContext as RedApp).red

/** Variante de desenvolvimento (`br.redzin.app.dev`): aceita servidor local sem HTTPS. */
val VARIANTE_DEV = BuildConfig.BUILD_TYPE == "debug"

/** AES-GCM com chave que nunca sai do Android Keystore. O texto cifrado fica no DataStore (fora de backups). */
object CofreKeystore : Cofre {
    private const val ALIAS = "red_credencial_leitura"
    private const val TRANSFORMACAO = "AES/GCM/NoPadding"

    private fun chave(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
        }.generateKey()
    }

    override fun fechar(texto: String): String {
        val c = Cipher.getInstance(TRANSFORMACAO).apply { init(Cipher.ENCRYPT_MODE, chave()) }
        return Base64.encodeToString(c.iv + c.doFinal(texto.toByteArray()), Base64.NO_WRAP)
    }

    override fun abrir(cifrado: String): String? = runCatching {
        val b = Base64.decode(cifrado, Base64.NO_WRAP)
        val c = Cipher.getInstance(TRANSFORMACAO).apply { init(Cipher.DECRYPT_MODE, chave(), GCMParameterSpec(128, b, 0, 12)) }
        String(c.doFinal(b, 12, b.size - 12))
    }.getOrNull()
}
