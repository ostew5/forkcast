package app.servings;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Stores the Anthropic key encrypted with a key held in Android's Keystore. */
final class KeyVault {
    private static final String ALIAS = "servings_api_key";
    private final SharedPreferences prefs;

    KeyVault(Context c) { prefs = c.getSharedPreferences("vault", Context.MODE_PRIVATE); }

    private SecretKey secret() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(ALIAS)) return (SecretKey) ks.getKey(ALIAS, null);
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    boolean has() { return prefs.contains("data"); }

    void set(String key) throws Exception {
        if (key.isEmpty()) { prefs.edit().clear().commit(); return; }
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, secret());
        byte[] out = c.doFinal(key.getBytes("UTF-8"));
        prefs.edit().putString("iv", Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
                .putString("data", Base64.encodeToString(out, Base64.NO_WRAP)).commit();
    }

    String get() throws Exception {
        if (!has()) return null;
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, secret(),
                new GCMParameterSpec(128, Base64.decode(prefs.getString("iv", ""), Base64.NO_WRAP)));
        return new String(c.doFinal(Base64.decode(prefs.getString("data", ""), Base64.NO_WRAP)), "UTF-8");
    }
}
