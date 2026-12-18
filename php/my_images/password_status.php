<?php
require_once __DIR__ . '/common.php';
try {
    $db = myImagesDb();
    myImagesEnsureSchema($db);
    $uid = myImagesRequireUser();
    myImagesJson(200, ['status' => 'success', 'passwordSet' => myImagesPasswordHash($db, $uid) !== null]);
} catch (Throwable $error) { myImagesHandleError($error); }
