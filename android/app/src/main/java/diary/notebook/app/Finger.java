package diary.notebook.app;

import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricManager.Authenticators;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.provider.Settings;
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

/** Seals a secret with a key that the phone's own hardware holds, and that works only right after the sensor says yes.
    Android lets only sensors it rates strong guard a key. With a weaker one the app asks the sensor first, then uses the key. */
class Finger {
    private static final String NAME = "finger";
    private final DiaryActivity app;
    private CancellationSignal asking;

    Finger(DiaryActivity app) { this.app = app; }

    /** "ready"; "weak", ready but not rated strong; "none", no finger saved on this phone yet; "busy", not answering just now;
        "closed", kept from other apps; or nothing on a phone without a sensor. */
    String state() {
        BiometricManager m = app.getSystemService(BiometricManager.class);
        boolean sensor = app.getPackageManager().hasSystemFeature(PackageManager.FEATURE_FINGERPRINT);
        if (m == null) return "";
        if (Build.VERSION.SDK_INT < 30) return sensor ? named(m.canAuthenticate(), "ready") : "";
        String strong = named(m.canAuthenticate(Authenticators.BIOMETRIC_STRONG), "ready");
        if (!strong.equals("closed")) return strong;
        return sensor ? named(m.canAuthenticate(Authenticators.BIOMETRIC_WEAK), "weak") : "";
    }

    private static String named(int answer, String yes) {
        switch (answer) {
            case BiometricManager.BIOMETRIC_SUCCESS: return yes;
            case BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED: return "none";
            case BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE: return "busy";
            default: return "closed";
        }
    }

    /** Opens the phone's own page for saving a finger, and answers with the state afterwards. */
    void setUp(int id) {
        Intent add = new Intent(Settings.ACTION_FINGERPRINT_ENROLL);
        if (Build.VERSION.SDK_INT >= 30) {
            boolean strong = app.getSystemService(BiometricManager.class).canAuthenticate(Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED;
            add = new Intent(Settings.ACTION_BIOMETRIC_ENROLL)
                    .putExtra(Settings.EXTRA_BIOMETRIC_AUTHENTICATORS_ALLOWED, strong ? Authenticators.BIOMETRIC_STRONG : Authenticators.BIOMETRIC_WEAK);
        }
        app.visit(() -> app.answer(id, true, state()), add, new Intent(Settings.ACTION_SECURITY_SETTINGS), new Intent(Settings.ACTION_SETTINGS));
    }

    void seal(int id, String secret) {
        boolean weak = state().equals("weak");
        try {
            KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            g.init(new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256)
                    .setUserAuthenticationRequired(!weak).setInvalidatedByBiometricEnrollment(!weak).build());
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, g.generateKey());
            ask(id, c, weak, "Turn on fingerprint", (done) -> text(done.getIV()) + "." + text(done.doFinal(secret.getBytes(StandardCharsets.UTF_8))) + (weak ? ".weak" : ""));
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
            ask(id, c, part.length > 2, "Open your diary", (done) -> new String(done.doFinal(Base64.decode(part[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
        } catch (KeyPermanentlyInvalidatedException e) { app.answer(id, false, "gone"); // a finger was added or removed on this phone
        } catch (Exception e) { app.answer(id, false, "sensor"); }
    }

    private interface Use { String run(Cipher c) throws GeneralSecurityException; }

    private void ask(int id, Cipher cipher, boolean weak, String title, Use use) {
        if (asking != null) asking.cancel();
        asking = new CancellationSignal();
        BiometricPrompt.Builder b = new BiometricPrompt.Builder(app).setTitle(title)
                .setNegativeButton("Cancel", app.getMainExecutor(), (d, w) -> app.answer(id, false, "NotAllowedError"));
        if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(weak ? Authenticators.BIOMETRIC_WEAK : Authenticators.BIOMETRIC_STRONG);
        BiometricPrompt.AuthenticationCallback then = new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult r) {
                try { app.answer(id, true, use.run(cipher)); } catch (GeneralSecurityException | RuntimeException e) { app.answer(id, false, "sensor"); }
            }
            @Override public void onAuthenticationError(int code, CharSequence why) {
                boolean stopped = code == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_CANCELED || code == BiometricPrompt.BIOMETRIC_ERROR_TIMEOUT;
                app.answer(id, false, stopped ? "NotAllowedError" : "sensor");
            }
        };
        if (weak) b.build().authenticate(asking, app.getMainExecutor(), then);
        else b.build().authenticate(new BiometricPrompt.CryptoObject(cipher), asking, app.getMainExecutor(), then);
    }

    private static String text(byte[] b) { return Base64.encodeToString(b, Base64.NO_WRAP); }
}
