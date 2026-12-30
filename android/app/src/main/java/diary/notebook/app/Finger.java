package diary.notebook.app;

import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Seals a secret with a key that the phone's own hardware holds, and that works only right after the sensor says yes. */
class Finger {
    private static final String NAME = "finger";
    private final DiaryActivity app;
    private CancellationSignal asking;

    Finger(DiaryActivity app) { this.app = app; }

    boolean ready() {
        BiometricManager m = app.getSystemService(BiometricManager.class);
        if (m == null) return false;
        if (Build.VERSION.SDK_INT >= 30) return m.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
        return app.getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT) && m.canAuthenticate() == BiometricManager.BIOMETRIC_SUCCESS;
    }

    void seal(int id, String secret) {
        try {
            KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
                    .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true).build());
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, g.generateKey());
            ask(id, c, "Turn on fingerprint", (done) -> text(done.getIV()) + "." + text(done.doFinal(secret.getBytes(StandardCharsets.UTF_8))));
        } catch (GeneralSecurityException | RuntimeException e) { app.answer(id, false, "sensor"); }
    }

    void open(int id, String sealed) {
        try {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            SecretKey key = (SecretKey) store.getKey(NAME, null);
            if (key == null) { app.answer(id, false, "gone"); return; } // the app was deleted and installed again
            String[] part = sealed.split("\\.");
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(part[0], Base64.NO_WRAP)));
            ask(id, c, "Open your diary", (done) -> new String(done.doFinal(Base64.decode(part[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
        } catch (KeyPermanentlyInvalidatedException e) { app.answer(id, false, "gone"); // a finger was added or removed on this phone
        } catch (Exception e) { app.answer(id, false, "sensor"); }
    }

    private interface Use { String run(Cipher c) throws GeneralSecurityException; }

    private void ask(int id, Cipher cipher, String title, Use use) {
        if (asking != null) asking.cancel();
        asking = new CancellationSignal();
        BiometricPrompt.Builder b = new BiometricPrompt.Builder(app).setTitle(title)
                .setNegativeButton("Cancel", app.getMainExecutor(), (d, w) -> app.answer(id, false, "NotAllowedError"));
        if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        b.build().authenticate(new BiometricPrompt.CryptoObject(cipher), asking, app.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                try { app.answer(id, true, use.run(r.getCryptoObject().getCipher())); } catch (GeneralSecurityException | RuntimeException e) { app.answer(id, false, "sensor"); }
            }
            @Override public void onAuthenticationError(int code, CharSequence why) {
                boolean stopped = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT;
                app.answer(id, false, stopped ? "NotAllowedError" : "sensor");
            }
        });
    }

    private static String text(byte[] b) { return Base64.encodeToString(b, Base64.NO_WRAP); }
}
