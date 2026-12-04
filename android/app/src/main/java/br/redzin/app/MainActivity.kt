package br.redzin.app

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.graphics.Color

class MainActivity : ComponentActivity() {
    /** ID pedido pelo widget; a tela consome e zera. */
    private val pedido = mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (savedInstanceState == null) pedido.value = intent.getStringExtra(EXTRA_MATERIA)
        setContent {
            MaterialTheme(colorScheme = if (isSystemInDarkTheme()) ESCURO else CLARO) { App(red, pedido) }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        pedido.value = intent.getStringExtra(EXTRA_MATERIA)
    }
}

// Laranja do Red (#db532f) escurecido para texto branco passar de 4.5:1.
private val CLARO = lightColorScheme(
    primary = Color(0xFFA8381B),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFFFDBD0),
    onPrimaryContainer = Color(0xFF3A0B00),
    tertiaryContainer = Color(0xFFFFE08A),
    onTertiaryContainer = Color(0xFF2B2000),
    background = Color(0xFFFFF8F4),
    surface = Color(0xFFFFF8F4),
)
private val ESCURO = darkColorScheme(
    primary = Color(0xFFFFB59E),
    onPrimary = Color(0xFF5E1600),
    primaryContainer = Color(0xFF7F2A10),
    onPrimaryContainer = Color(0xFFFFDBD0),
    tertiaryContainer = Color(0xFF574500),
    onTertiaryContainer = Color(0xFFFFE08A),
    background = Color(0xFF1B1412),
    surface = Color(0xFF1B1412),
)
