# My Images deployment

Upload this directory as `/api/my_images/` on the PHP host. The PHP process needs `pdo_mysql`, `openssl`, `curl`, and `fileinfo`; the database account needs permission to create the three My Images tables. Encrypted files are written to `private_storage/`, which must be writable by PHP. Keep the included `.htaccess`; if the host uses Nginx, configure an equivalent deny rule or set `MY_IMAGES_STORAGE_PATH` to a directory outside the web root.

Set a private server environment variable named `MY_IMAGES_ENCRYPTION_KEY` to a base64 encoded, random 32-byte key. Generate it on the server with:

```sh
php -r "echo base64_encode(random_bytes(32)), PHP_EOL;"
```

Do not put this key in the app or commit it. Keep a secure backup: losing it makes the stored encrypted image files unrecoverable. PHP verifies Firebase ID tokens against the HearthOS project's signing certificates and limits every image operation to the signed-in user's UID. The first successful request creates the database tables.
