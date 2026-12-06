import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// Chave de assinatura local (fora do Git). Sem ela, o assembleRelease sai sem assinatura.
val assinatura = rootProject.file("assinatura.properties")

android {
    namespace = "br.redzin.app"
    compileSdk { version = release(37) { minorApiLevel = 2 } }

    defaultConfig {
        applicationId = "br.redzin.app"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.0"
    }

    signingConfigs {
        if (assinatura.exists()) create("release") {
            val p = Properties().apply { assinatura.inputStream().use(::load) }
            storeFile = rootProject.file(p.getProperty("arquivo"))
            storePassword = p.getProperty("senha")
            keyAlias = p.getProperty("alias")
            keyPassword = p.getProperty("senha")
        }
    }

    buildTypes {
        // as duas passam pelo R8: o teste no emulador com a dev exercita o mesmo código otimizado do release
        all {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
        debug {
            // variante de desenvolvimento: instala ao lado da normal e aceita http://10.0.2.2 (servidor local)
            applicationIdSuffix = ".dev"
            isDebuggable = false // R8 completo, igual ao release
        }
        release {
            signingConfig = signingConfigs.findByName("release")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// Empacota os quadros WebP originais dos personagens (arte/red3d e arte/dot3d) como drawables, sem copiar a arte para o Git.
abstract class CopiarQuadros : DefaultTask() {
    @get:InputFiles @get:PathSensitive(PathSensitivity.RELATIVE) abstract val origens: ConfigurableFileCollection
    @get:OutputDirectory abstract val saida: DirectoryProperty

    @TaskAction
    fun copiar() {
        val destino = saida.get().dir("drawable-nodpi").asFile.apply { deleteRecursively(); mkdirs() }
        origens.asFileTree.filter { it.extension == "webp" }.forEach { it.copyTo(File(destino, it.name)) }
    }
}

val copiarQuadros = tasks.register<CopiarQuadros>("copiarQuadros") {
    origens.from(rootProject.file("../arte/red3d/quadros"), rootProject.file("../arte/dot3d/quadros"))
}

androidComponents {
    onVariants { it.sources.res?.addGeneratedSourceDirectory(copiarQuadros, CopiarQuadros::saida) }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2026.12.00")
    implementation(composeBom)
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.core:core-ktx:1.19.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("androidx.glance:glance-appwidget:1.2.0")
    implementation("androidx.work:work-runtime-ktx:2.12.0")
    implementation("androidx.datastore:datastore-preferences:1.3.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")

    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver3:5.5.1")
}
