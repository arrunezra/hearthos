<?php
require_once __DIR__ . '/session.php';
if ($_SERVER['REQUEST_METHOD'] !== 'POST') myImagesJson(405, ['status' => 'error', 'message' => 'POST is required.']);
$createdPath = null;
try {
    $db = myImagesDb();
    myImagesEnsureSchema($db);
    $uid = myImagesRequireUser();
    myImagesRequireUnlockedSession($db, $uid, $_POST);
    if (!isset($_FILES['file']) || $_FILES['file']['error'] !== UPLOAD_ERR_OK) myImagesJson(400, ['status' => 'error', 'message' => 'Choose an image to upload.']);
    $file = $_FILES['file'];
    if ((int)$file['size'] <= 0 || (int)$file['size'] > MY_IMAGES_MAX_FILE_BYTES) myImagesJson(413, ['status' => 'error', 'message' => 'Images must be smaller than 15 MB.']);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
    $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'image/gif' => 'gif'];
    if (!is_string($mime) || !isset($extensions[$mime])) myImagesJson(415, ['status' => 'error', 'message' => 'Only JPEG, PNG, WEBP, and GIF images are supported.']);
    $plainBytes = file_get_contents($file['tmp_name']);
    if (!is_string($plainBytes)) throw new RuntimeException('Could not read uploaded image.');
    $storageName = bin2hex(random_bytes(32));
    $directory = myImagesStorageDirectory();
    $createdPath = $directory . DIRECTORY_SEPARATOR . $storageName . '.enc';
    if (file_put_contents($createdPath, myImagesEncrypt($plainBytes), LOCK_EX) === false) throw new RuntimeException('Could not store encrypted image.');
    chmod($createdPath, 0600);
    $name = basename((string)($file['name'] ?? ('image.' . $extensions[$mime])));
    $stmt = $db->prepare('INSERT INTO my_images (user_id, storage_name, original_name, mime_type, byte_size) VALUES (:uid, :storage, :name, :mime, :size)');
    $stmt->execute([':uid' => $uid, ':storage' => $storageName, ':name' => substr($name, 0, 255), ':mime' => $mime, ':size' => strlen($plainBytes)]);
    myImagesJson(200, ['status' => 'success', 'message' => 'Encrypted image saved.', 'id' => (int)$db->lastInsertId()]);
} catch (Throwable $error) {
    if ($createdPath && is_file($createdPath)) @unlink($createdPath);
    myImagesHandleError($error);
}
