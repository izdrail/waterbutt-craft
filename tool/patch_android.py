#!/usr/bin/env python3
"""Patch the freshly generated android/ scaffolding (flutter create) for
Water-butt Craft:
  1. human app label in AndroidManifest.xml
  2. env-driven release signing (same model as the greader workflow):
     KEYSTORE_FILE / KEYSTORE_PASSWORD / KEY_PASSWORD / KEY_ALIAS.
     Without KEYSTORE_FILE the release build falls back to debug signing.
Handles both the Kotlin DSL (build.gradle.kts) and Groovy (build.gradle)
Flutter templates. Run after `flutter create --platforms android .`."""
import sys, pathlib

root = pathlib.Path(__file__).resolve().parent.parent / 'android'
app = root / 'app'

# --- 1. app label
manifest = app / 'src' / 'main' / 'AndroidManifest.xml'
m = manifest.read_text()
assert 'android:label="waterbutt_craft"' in m, 'manifest label anchor missing'
manifest.write_text(m.replace('android:label="waterbutt_craft"',
                              'android:label="Water-butt Craft"'))
print('patched app label')

# --- 2. release signing
kts = app / 'build.gradle.kts'
groovy = app / 'build.gradle'
if kts.exists():
    f = kts
    t = f.read_text()
    assert '\nandroid {' in t, 'android block anchor missing'
    t = t.replace('\nandroid {', '''
android {
    signingConfigs {
        create("release") {
            val ks = System.getenv("KEYSTORE_FILE")
            if (ks != null) {
                storeFile = file(ks)
                storePassword = System.getenv("KEYSTORE_PASSWORD")
                keyAlias = System.getenv("KEY_ALIAS") ?: "waterbutt"
                keyPassword = System.getenv("KEY_PASSWORD")
            }
        }
    }
''', 1)
    anchor = 'signingConfig = signingConfigs.getByName("debug")'
    assert anchor in t, 'release signingConfig anchor missing'
    t = t.replace(anchor,
        'signingConfig = if (System.getenv("KEYSTORE_FILE") != null) '
        'signingConfigs.getByName("release") else signingConfigs.getByName("debug")', 1)
elif groovy.exists():
    f = groovy
    t = f.read_text()
    assert '\nandroid {' in t, 'android block anchor missing'
    t = t.replace('\nandroid {', '''
android {
    signingConfigs {
        release {
            def ks = System.getenv("KEYSTORE_FILE")
            if (ks != null) {
                storeFile file(ks)
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS") ?: "waterbutt"
                keyPassword System.getenv("KEY_PASSWORD")
            }
        }
    }
''', 1)
    anchor = 'signingConfig = signingConfigs.debug'
    assert anchor in t, 'release signingConfig anchor missing'
    t = t.replace(anchor,
        'signingConfig = System.getenv("KEYSTORE_FILE") != null '
        '? signingConfigs.release : signingConfigs.debug', 1)
else:
    sys.exit('no android/app/build.gradle[.kts] found - run flutter create first')

f.write_text(t)
print('patched release signing in', f.name)
