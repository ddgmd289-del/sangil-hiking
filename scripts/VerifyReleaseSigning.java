import com.android.apksig.ApkVerifier;
import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.*;
import java.util.jar.*;

/** Verifies payload signing against the public certificate from the existing upload keystore. */
class VerifyReleaseSigning {
    static void require(boolean condition, String message) {
        if (!condition) throw new IllegalStateException(message);
    }
    static String fingerprint(Certificate certificate) throws Exception {
        return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(certificate.getEncoded()));
    }
    static void verifyBundle(File file, X509Certificate expected) throws Exception {
        int count = 0;
        try (JarFile jar = new JarFile(file, true)) {
            var entries = jar.entries();
            while (entries.hasMoreElements()) {
                JarEntry e = entries.nextElement();
                if (e.isDirectory() || e.getName().startsWith("META-INF/")) continue;
                try (InputStream in = jar.getInputStream(e)) { in.transferTo(OutputStream.nullOutputStream()); }
                CodeSigner[] signers = e.getCodeSigners();
                require(signers != null && signers.length == 1, "Unsigned or multiple signers: " + e.getName());
                var leaf = signers[0].getSignerCertPath().getCertificates().get(0);
                require(expected.equals(leaf), "Unexpected AAB signer: " + e.getName());
                count++;
            }
        }
        require(count > 0, "No signed payload entries");
        System.out.println("Signed AAB payload entries verified: " + count);
    }
    public static void main(String[] args) throws Exception {
        require(args.length == 3, "Usage: VerifyReleaseSigning APK AAB public-cert.der");
        X509Certificate expected;
        try (InputStream in = Files.newInputStream(Path.of(args[2]))) {
            expected = (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(in);
        }
        var apk = new ApkVerifier.Builder(new File(args[0])).build().verify();
        require(apk.isVerified(), "APK signature verification failed");
        require(apk.getSignerCertificates().size() == 1 && expected.equals(apk.getSignerCertificates().get(0)), "APK signer does not match configured upload certificate");
        verifyBundle(new File(args[1]), expected);
        System.out.println("APK and AAB signer match configured upload certificate");
        System.out.println("release_signer_sha256=" + fingerprint(expected));
    }
}
