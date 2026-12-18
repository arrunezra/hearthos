<?php
declare(strict_types=1);

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('X-Content-Type-Options: nosniff');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

require_once __DIR__ . '/../config/database.php';

const MY_IMAGES_PROJECT_ID = 'hearthos-7492c';
const MY_IMAGES_MAX_FILE_BYTES = 15 * 1024 * 1024;

function myImagesDb(): PDO {
    return Database::getInstance();
}

function myImagesEnsureSchema(PDO $db): void {
    $db->exec("CREATE TABLE IF NOT EXISTS my_image_passwords (
        user_id VARCHAR(128) NOT NULL PRIMARY KEY,
        password_hash VARCHAR(255) NOT NULL,
        failed_attempts INT NOT NULL DEFAULT 0,
        locked_until DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $db->exec("CREATE TABLE IF NOT EXISTS my_images (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id VARCHAR(128) NOT NULL,
        storage_name CHAR(64) NOT NULL UNIQUE,
        original_name VARCHAR(255) NOT NULL,
        mime_type VARCHAR(100) NOT NULL,
        byte_size BIGINT UNSIGNED NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_my_images_owner_date (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");

    $db->exec("CREATE TABLE IF NOT EXISTS my_image_sessions (
        token_hash CHAR(64) NOT NULL PRIMARY KEY,
        user_id VARCHAR(128) NOT NULL,
        expires_at DATETIME NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_my_image_sessions_user (user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
}

function myImagesJson(int $status, array $payload): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES);
    exit;
}

function myImagesInput(): array {
    $decoded = json_decode(file_get_contents('php://input'), true);
    return is_array($decoded) ? $decoded : $_POST;
}

function myImagesBearerToken(): string {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/^Bearer\s+(.+)$/i', trim($header), $matches)) {
        myImagesJson(401, ['status' => 'error', 'message' => 'Firebase sign-in is required.']);
    }
    return trim($matches[1]);
}

function myImagesBase64UrlDecode(string $value): string|false {
    $value = strtr($value, '-_', '+/');
    $value .= str_repeat('=', (4 - strlen($value) % 4) % 4);
    return base64_decode($value, true);
}

function myImagesFirebaseCerts(): array {
    $cacheFile = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'hearthos_firebase_signing_certs.json';
    $cacheAge = is_file($cacheFile) ? time() - (int)filemtime($cacheFile) : PHP_INT_MAX;
    if ($cacheAge < 3600) {
        $cached = json_decode((string)file_get_contents($cacheFile), true);
        if (is_array($cached)) return $cached;
    }
    if (!function_exists('curl_init')) {
        throw new RuntimeException('PHP cURL is required to verify Firebase sign-in tokens.');
    }
    $curl = curl_init('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com');
    curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8]);
    $body = curl_exec($curl);
    $status = (int)curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    curl_close($curl);
    $certs = is_string($body) ? json_decode($body, true) : null;
    if ($status !== 200 || !is_array($certs)) {
        throw new RuntimeException('Could not retrieve Firebase token verification certificates.');
    }
    @file_put_contents($cacheFile, json_encode($certs), LOCK_EX);
    return $certs;
}

function myImagesRequireUser(): string {
    $token = myImagesBearerToken();
    $parts = explode('.', $token);
    if (count($parts) !== 3) myImagesJson(401, ['status' => 'error', 'message' => 'Invalid Firebase token.']);
    $header = json_decode((string)myImagesBase64UrlDecode($parts[0]), true);
    $claims = json_decode((string)myImagesBase64UrlDecode($parts[1]), true);
    $signature = myImagesBase64UrlDecode($parts[2]);
    if (!is_array($header) || !is_array($claims) || $signature === false || ($header['alg'] ?? '') !== 'RS256') {
        myImagesJson(401, ['status' => 'error', 'message' => 'Invalid Firebase token.']);
    }
    try {
        $certs = myImagesFirebaseCerts();
    } catch (Throwable $error) {
        error_log('[My Images] Firebase certificate error: ' . $error->getMessage());
        myImagesJson(503, ['status' => 'error', 'message' => 'Authentication service is temporarily unavailable.']);
    }
    $cert = $certs[$header['kid'] ?? ''] ?? null;
    $verified = is_string($cert) ? openssl_verify($parts[0] . '.' . $parts[1], $signature, $cert, OPENSSL_ALGO_SHA256) : 0;
    $now = time();
    $uid = $claims['sub'] ?? '';
    $valid = $verified === 1
        && ($claims['aud'] ?? '') === MY_IMAGES_PROJECT_ID
        && ($claims['iss'] ?? '') === 'https://securetoken.google.com/' . MY_IMAGES_PROJECT_ID
        && is_string($uid) && $uid !== '' && strlen($uid) <= 128
        && (int)($claims['exp'] ?? 0) > $now
        && (int)($claims['iat'] ?? 0) <= $now + 60
        && (int)($claims['auth_time'] ?? 0) <= $now + 60;
    if (!$valid) myImagesJson(401, ['status' => 'error', 'message' => 'Firebase sign-in expired. Please sign in again.']);
    return $uid;
}

function myImagesPasswordHash(PDO $db, string $uid): ?array {
    $stmt = $db->prepare('SELECT password_hash, failed_attempts, locked_until FROM my_image_passwords WHERE user_id = :uid LIMIT 1');
    $stmt->execute([':uid' => $uid]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row ?: null;
}

function myImagesVerifyPassword(PDO $db, string $uid, string $password): void {
    $row = myImagesPasswordHash($db, $uid);
    if (!$row) myImagesJson(409, ['status' => 'error', 'message' => 'Set a My Images password first.']);
    if (!empty($row['locked_until']) && strtotime($row['locked_until']) > time()) {
        myImagesJson(429, ['status' => 'error', 'message' => 'Too many incorrect attempts. Try again later.']);
    }
    if (password_verify($password, $row['password_hash'])) {
        $stmt = $db->prepare('UPDATE my_image_passwords SET failed_attempts = 0, locked_until = NULL WHERE user_id = :uid');
        $stmt->execute([':uid' => $uid]);
        return;
    }
    $attempts = (int)$row['failed_attempts'] + 1;
    $lockedUntil = $attempts >= 5 ? date('Y-m-d H:i:s', time() + 900) : null;
    $stmt = $db->prepare('UPDATE my_image_passwords SET failed_attempts = :attempts, locked_until = :locked WHERE user_id = :uid');
    $stmt->execute([':attempts' => $attempts, ':locked' => $lockedUntil, ':uid' => $uid]);
    myImagesJson(401, ['status' => 'error', 'message' => $lockedUntil ? 'Too many incorrect attempts. Try again in 15 minutes.' : 'Incorrect My Images password.']);
}

function myImagesEncryptionKey(): string {
    $configured = getenv('MY_IMAGES_ENCRYPTION_KEY');
    $key = is_string($configured) ? base64_decode($configured, true) : false;
    if (!is_string($key) || strlen($key) !== 32) {
        throw new RuntimeException('Server MY_IMAGES_ENCRYPTION_KEY must be a base64 encoded 32-byte key.');
    }
    return $key;
}

function myImagesStorageDirectory(): string {
    $configured = getenv('MY_IMAGES_STORAGE_PATH');
    $directory = is_string($configured) && trim($configured) !== ''
        ? rtrim($configured, DIRECTORY_SEPARATOR)
        : __DIR__ . '/private_storage';
    if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
        throw new RuntimeException('Could not create the private image storage folder.');
    }
    return $directory;
}

function myImagesEncrypt(string $plainText): string {
    $key = myImagesEncryptionKey();
    $nonce = random_bytes(12);
    $tag = '';
    $cipherText = openssl_encrypt($plainText, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $nonce, $tag);
    if (!is_string($cipherText) || strlen($tag) !== 16) throw new RuntimeException('Image encryption failed.');
    return "HIMG1" . $nonce . $tag . $cipherText;
}

function myImagesDecrypt(string $encrypted): string {
    if (strlen($encrypted) < 33 || substr($encrypted, 0, 5) !== 'HIMG1') {
        throw new RuntimeException('Encrypted image data is invalid.');
    }
    $plainText = openssl_decrypt(substr($encrypted, 33), 'aes-256-gcm', myImagesEncryptionKey(), OPENSSL_RAW_DATA, substr($encrypted, 5, 12), substr($encrypted, 17, 16));
    if (!is_string($plainText)) throw new RuntimeException('Image decryption failed.');
    return $plainText;
}

function myImagesHandleError(Throwable $error): never {
    error_log('[My Images] ' . $error->getMessage());
    myImagesJson(500, ['status' => 'error', 'message' => 'My Images operation failed.']);
}
