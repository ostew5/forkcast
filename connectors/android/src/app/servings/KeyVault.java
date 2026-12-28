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

/** Stores API keys encrypted with a key held in Android's Keystore. Each is kept with the one origin it may be sent to.
 *  Before 2.0 there was a single Anthropic key under "iv" and "data", which still works. */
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

    private static String at(String id, String f) { return id + ":" + f; }
    private boolean old(String id) { return "anthropic".equals(id) && !prefs.contains(at(id, "data")) && prefs.contains("data"); }

    boolean has(String id) { return prefs.contains(at(id, "data")) || old(id); }
    boolean any() { return !prefs.getAll().isEmpty(); }

    void set(String id, String key, String origin) throws Exception {
        SharedPreferences.Editor e = prefs.edit();
        if ("anthropic".equals(id)) e.remove("iv").remove("data");
        if (key.isEmpty()) { e.remove(at(id, "iv")).remove(at(id, "data")).remove(at(id, "origin")).commit(); return; }
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, secret());
        byte[] out = c.doFinal(key.getBytes("UTF-8"));
        e.putString(at(id, "origin"), origin).putString(at(id, "iv"), Base64.encodeToString(c.getIV(), Base64.NO_WRAP))
                .putString(at(id, "data"), Base64.encodeToString(out, Base64.NO_WRAP)).commit();
    }

    /** The key, or null if there isn't one. Throws if it was saved for a different address. */
    String get(String id, String origin) throws Exception {
        if (!has(id)) return null;
        boolean old = old(id);
        if (!(old ? "https://api.anthropic.com" : prefs.getString(at(id, "origin"), "")).equals(origin))
            throw new java.io.IOException("This key was saved for a different address, so it wasn't sent");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, secret(),
                new GCMParameterSpec(128, Base64.decode(prefs.getString(old ? "iv" : at(id, "iv"), ""), Base64.NO_WRAP)));
        return new String(c.doFinal(Base64.decode(prefs.getString(old ? "data" : at(id, "data"), ""), Base64.NO_WRAP)), "UTF-8");
    }
}
