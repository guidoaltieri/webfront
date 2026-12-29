<?php
/**
 * Plugin Name: WebFrontline
 * Description: Il gioco WebFrontline a pagina intera: strategia in tempo reale, con account dei giocatori, amici, sfide, classifica e partite online. La pagina del gioco non usa il tema né mostra elementi di WordPress.
 * Version: 1.5.0
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * Author: WebFrontline
 * License: GPL-2.0-or-later
 * Text Domain: webfrontline
 */

if (!defined('ABSPATH')) exit;

define('WEBFRONTLINE_DIR', __DIR__ . '/game');
define('WEBFRONTLINE_VERSION', '1.5.0'); // da aggiornare insieme a "Version" qui sopra a ogni nuova versione
const WEBFRONTLINE_ROLE = 'webfrontline_player';
const WEBFRONTLINE_DB = 1;

require_once __DIR__ . '/sync.php';

/* ---------------------------------------------------------------------------
 * Impostazioni
 * ------------------------------------------------------------------------- */
function webfrontline_opt($key) {
    // di base il gioco è la home del sito e il resto del sito pubblico è nascosto
    $defaults = ['slug' => 'webfrontline', 'front' => 1, 'only' => 1, 'reg' => 'open', 'fast' => 1, 'p_owner' => '', 'p_email' => '', 'donate' => '', 'mail_from' => '', 'p2p' => 1, 'ice' => '', 'cf_key' => '', 'cf_token' => ''];
    $o = get_option('webfrontline_settings', []);
    return isset($o[$key]) ? $o[$key] : $defaults[$key];
}
// registrazioni: 'open' (libere), 'invite' (solo su invito), 'closed' (chiuse)
function webfrontline_reg_mode() { $m = webfrontline_opt('reg'); return in_array($m, ['open', 'invite', 'closed'], true) ? $m : 'open'; }

/* ---------------------------------------------------------------------------
 * Inviti
 * ------------------------------------------------------------------------- */
// link per le donazioni (es. https://paypal.me/nome): vuoto = la voce «Sostieni WebFrontline» non compare
function webfrontline_donate() { $d = (string) webfrontline_opt('donate'); return preg_match('#^https://[^\s"\'<>\\\\]{4,300}$#', $d) ? $d : ''; }
// email del gioco (inviti, recupero della password): partono a nome «WebFrontline» e dall'indirizzo scelto nelle impostazioni
// (vuoto = quello di WordPress); il mittente cambia solo per questi messaggi, non per il resto del sito
function webfrontline_mail($to, $subject, $body, $headers = []) {
    $from = trim((string) webfrontline_opt('mail_from'));
    $f = function ($x) use ($from) { return $from !== '' && is_email($from) ? $from : $x; };
    $n = function () { return 'WebFrontline'; };
    add_filter('wp_mail_from', $f, 99); add_filter('wp_mail_from_name', $n, 99);
    $ok = wp_mail($to, $subject, $body, $headers);
    remove_filter('wp_mail_from', $f, 99); remove_filter('wp_mail_from_name', $n, 99);
    return $ok;
}
function webfrontline_valid_email($e) { return $e === '' || (strlen($e) <= 254 && is_email($e)); }
// invito per email: due versioni dello stesso messaggio (grafica e testo semplice)
function webfrontline_send_invite_mail($job) {
    $email = (string) get_user_meta((int) $job['to'], 'webfrontline_email', true);
    if ($email === '' || get_user_meta((int) $job['to'], 'webfrontline_mail_off', true)) return;
    $m = wcq_invite_mail($job['from'], $job['room'], $job['code'], home_url(webfrontline_base_path()), (string) get_user_meta((int) $job['to'], 'webfrontline_lang', true));
    $alt = function ($ph) use ($m) { $ph->AltBody = $m['text']; };
    add_action('phpmailer_init', $alt);
    webfrontline_mail($email, $m['subject'], $m['html'], ['Content-Type: text/html; charset=UTF-8']);
    remove_action('phpmailer_init', $alt);
}
// inviti messi in coda dalla risposta veloce: partono alla prima richiesta normale (e comunque ogni ora)
function webfrontline_mail_flush() {
    if (!get_option('webfrontline_mailq')) return;
    if (!wcq_lock('mailq')) return;
    wp_cache_delete('webfrontline_mailq', 'options');
    $q = get_option('webfrontline_mailq'); delete_option('webfrontline_mailq');
    wcq_unlock('mailq');
    if (is_array($q)) foreach ($q as $job) if (is_array($job) && time() - (int) $job['at'] < 1800) webfrontline_send_invite_mail($job);
}
add_action('webfrontline_sweep', 'webfrontline_mail_flush');
function webfrontline_invites() { $i = get_option('webfrontline_invites', []); return is_array($i) ? $i : []; }
function webfrontline_save_invites($i) { update_option('webfrontline_invites', $i, false); }
function webfrontline_new_code() {
    $abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // senza caratteri ambigui (0/O, 1/I/L)
    $c = '';
    for ($k = 0; $k < 8; $k++) $c .= $abc[random_int(0, strlen($abc) - 1)];
    return substr($c, 0, 4) . '-' . substr($c, 4);
}
function webfrontline_norm_code($c) {
    $c = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', is_scalar($c) ? (string) $c : ''));
    return strlen($c) === 8 ? substr($c, 0, 4) . '-' . substr($c, 4) : '';
}
function webfrontline_invite_state($x) {
    if (!empty($x['revoked'])) return 'revocato';
    if (!empty($x['expires']) && $x['expires'] < time()) return 'scaduto';
    if (!empty($x['max']) && $x['used'] >= $x['max']) return 'esaurito';
    return 'attivo';
}
function webfrontline_invite_link($code) { return add_query_arg('invito', $code, home_url(webfrontline_base_path())); }

// percorso base del gioco, es. "/webfrontline/" (oppure "/" se è la home del sito)
function webfrontline_base_path() {
    $home = trailingslashit((string) wp_parse_url(home_url('/'), PHP_URL_PATH));
    if (webfrontline_opt('front')) return $home;
    return $home . trim(webfrontline_opt('slug'), '/') . '/';
}

/* ---------------------------------------------------------------------------
 * Attivazione: ruolo dei giocatori, tabella dei turni, pulizia periodica
 * ------------------------------------------------------------------------- */
function webfrontline_install() {
    global $wpdb;
    add_role(WEBFRONTLINE_ROLE, 'Giocatore WebFrontline', []);   // nessun permesso nel pannello di amministrazione
    if (get_option('webfrontline_settings') === false) add_option('webfrontline_settings', ['slug' => 'webfrontline', 'front' => 1, 'only' => 1, 'reg' => 'open', 'fast' => 1]);
    if (get_option('webfrontline_invites') === false) add_option('webfrontline_invites', [], '', false);
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $t = wcq_table(); $cs = $wpdb->get_charset_collate();
    dbDelta("CREATE TABLE $t (
        id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
        code varchar(5) NOT NULL,
        n int(10) unsigned NOT NULL,
        c mediumtext NOT NULL,
        PRIMARY KEY  (id),
        KEY code_n (code, n)
    ) $cs;");
    update_option('webfrontline_db', WEBFRONTLINE_DB, false);
    if (!wp_next_scheduled('webfrontline_sweep')) wp_schedule_event(time() + 600, 'hourly', 'webfrontline_sweep');
}
register_activation_hook(__FILE__, 'webfrontline_install');
register_deactivation_hook(__FILE__, function () { wp_clear_scheduled_hook('webfrontline_sweep'); });
add_action('webfrontline_sweep', 'wcq_sweep_all');   // stanze abbandonate: si chiudono anche se nessuno guarda l'elenco
// aggiornamento del plugin senza passare dall'attivazione: la tabella si crea al primo giro
add_action('admin_init', function () { if ((int) get_option('webfrontline_db') < WEBFRONTLINE_DB) webfrontline_install(); });

// i giocatori non devono mai finire nel pannello di WordPress né vedere la barra in alto
add_action('admin_init', function () {
    $u = wp_get_current_user();
    if ($u && in_array(WEBFRONTLINE_ROLE, (array) $u->roles, true) && !wp_doing_ajax()) { wp_safe_redirect(home_url(webfrontline_base_path())); exit; }
});
add_filter('show_admin_bar', function ($show) {
    $u = wp_get_current_user();
    return ($u && in_array(WEBFRONTLINE_ROLE, (array) $u->roles, true)) ? false : $show;
});

/* ---------------------------------------------------------------------------
 * Instradamento: le richieste sotto il percorso del gioco vengono servite qui,
 * prima che WordPress carichi tema, intestazioni o altro.
 * ------------------------------------------------------------------------- */
add_action('init', 'webfrontline_route', 0);

// chi gestisce il sito continua a vedere tutto (anteprime, editor, pagine)
function webfrontline_is_staff() { return is_user_logged_in() && current_user_can('edit_posts'); }

function webfrontline_route() {
    if (is_admin() || wp_doing_ajax() || wp_doing_cron() || (defined('XMLRPC_REQUEST') && XMLRPC_REQUEST)) return;
    if (PHP_SAPI === 'cli' || (defined('WP_CLI') && WP_CLI) || empty($_SERVER['REQUEST_METHOD'])) return;   // da riga di comando (WP-CLI) il sito resta di WordPress
    if (isset($GLOBALS['pagenow']) && $GLOBALS['pagenow'] === 'wp-login.php') return;
    $uri  = isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : '/';
    $path = rawurldecode((string) wp_parse_url($uri, PHP_URL_PATH));
    $base = webfrontline_base_path();

    // "/webfrontline" senza barra finale → "/webfrontline/"
    if ($base !== '/' && $path === rtrim($base, '/')) {
        $qs = wp_parse_url($uri, PHP_URL_QUERY);
        webfrontline_clean_headers();
        header('Location: ' . $base . ($qs ? '?' . $qs : ''), true, 301);
        exit;
    }
    $front = webfrontline_opt('front');
    $only = $front && webfrontline_opt('only') && !webfrontline_is_staff();
    if (strpos($path, $base) !== 0) return;
    $rel = substr($path, strlen($base));
    $gameFile = $rel === '' || preg_match('#^(api/|js/|css/|img/|manifest\.webmanifest$|sw\.js$|favicon\.ico$)#', $rel);

    if ($front && !$gameFile) {
        if (!$only) return;                     // il resto del sito resta di WordPress
        if (strpos($rel, 'wp-') === 0) return;  // file di WordPress e dei plugin (compresa la risposta veloce rt.php)
        webfrontline_clean_headers();            // "solo il gioco": ogni altro indirizzo pubblico porta al gioco
        header('Location: ' . $base, true, 302);
        exit;
    }
    // ?p=…, anteprime, ricerche: a WordPress solo se il resto del sito non è nascosto (o per lo staff)
    if ($front && $rel === '' && !empty($_GET) && !$only && (isset($_GET['p']) || isset($_GET['page_id']) || isset($_GET['preview']) || isset($_GET['s']) || isset($_GET['feed']))) return;

    webfrontline_clean_headers();
    if (strpos($rel, 'api/') === 0) { webfrontline_api(substr($rel, 4)); exit; }
    webfrontline_static($rel === '' ? 'index.html' : $rel);
    exit;
}

// toglie le intestazioni che rivelano PHP/WordPress
function webfrontline_clean_headers() {
    if (function_exists('header_remove')) { header_remove('X-Powered-By'); header_remove('X-Pingback'); header_remove('Link'); }
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
}

/* ---------------------------------------------------------------------------
 * File del gioco
 * ------------------------------------------------------------------------- */
function webfrontline_static($rel) {
    if ($rel === 'favicon.ico') $rel = 'img/favicon.ico';
    $allowed = preg_match('#^(index\.html|manifest\.webmanifest|sw\.js|(js|css|img)/[A-Za-z0-9_.-]+)$#', $rel);
    $root = realpath(WEBFRONTLINE_DIR);
    $file = $allowed ? realpath(WEBFRONTLINE_DIR . '/' . $rel) : false;
    if (!$file || !$root || strpos($file, $root . DIRECTORY_SEPARATOR) !== 0 || !is_file($file)) {
        status_header(404);
        header('Content-Type: text/plain; charset=utf-8');
        echo 'Non trovato';
        return;
    }
    $types = ['html' => 'text/html; charset=utf-8', 'js' => 'text/javascript; charset=utf-8', 'css' => 'text/css; charset=utf-8',
        'png' => 'image/png', 'svg' => 'image/svg+xml', 'ico' => 'image/x-icon', 'webmanifest' => 'application/manifest+json',
        'woff2' => 'font/woff2', 'txt' => 'text/plain; charset=utf-8'];
    $ext = strtolower(pathinfo($file, PATHINFO_EXTENSION));
    $mtime = filemtime($file);
    $isIndex = $rel === 'index.html';
    $etag = '"' . md5($rel . $mtime . filesize($file) . ($isIndex ? wcq_build() : '')) . '"';
    status_header(200);
    header('Content-Type: ' . (isset($types[$ext]) ? $types[$ext] : 'application/octet-stream'));
    // con ?v=<impronta> il file non cambia più: il browser può tenerlo; altrimenti chiede ogni volta se è cambiato
    header('Cache-Control: ' . (!$isIndex && !empty($_GET['v']) ? 'public, max-age=31536000, immutable' : 'no-cache'));
    header('ETag: ' . $etag);
    header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');
    if (isset($_SERVER['HTTP_IF_NONE_MATCH']) && trim(wp_unslash($_SERVER['HTTP_IF_NONE_MATCH'])) === $etag) { status_header(304); return; }
    if ($isIndex) {
        $b = wcq_build();
        $html = preg_replace('#(src|href)="((?:js|css)/[^"?]+)"#', '$1="$2?v=' . $b . '"', file_get_contents($file));
        $html = str_replace('<meta name="wf-build" content="">', '<meta name="wf-build" content="' . $b . '">', $html);
        header('Content-Length: ' . strlen($html));
        if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') echo $html;
        return;
    }
    header('Content-Length: ' . filesize($file));
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') readfile($file);
}

/* ---------------------------------------------------------------------------
 * API: account, giocatori, classifica (stesso formato del server Node)
 * ------------------------------------------------------------------------- */
function webfrontline_json($code, $data, $cookie = null) {
    if ($cookie !== null) setcookie('wcq_session', $cookie[0], ['expires' => $cookie[1], 'path' => '/', 'secure' => is_ssl(), 'httponly' => true, 'samesite' => 'Strict']);
    wcq_out($code, $data);
}
function webfrontline_ip() { return isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '0'; }
function webfrontline_new_session($uid) {
    $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    set_transient('webfrontline_s_' . hash('sha256', $token), (int) $uid . ':' . wcq_sgen($uid), WCQ_SESSION_DAYS * DAY_IN_SECONDS);
    return [$token, time() + WCQ_SESSION_DAYS * DAY_IN_SECONDS];
}
function webfrontline_current_user() { $id = wcq_session_user(); $u = $id ? get_userdata($id) : null; return $u ? $u : null; }
function webfrontline_user_json($u) {
    return ['id' => wcq_uid($u->ID), 'username' => $u->user_login, 'avatar' => wcq_avatar_of($u->ID),
        'rank' => !wcq_umeta($u->ID, 'webfrontline_rank_hidden'), 'online' => !wcq_umeta($u->ID, 'webfrontline_online_hidden'),
        'mail' => !wcq_umeta($u->ID, 'webfrontline_mail_off'), 'stats' => wcq_stats($u->ID)];
}
// solo per il proprio profilo: anche l'email (inviti e recupero della password)
function webfrontline_me_json($u) { return webfrontline_user_json($u) + ['email' => (string) get_user_meta($u->ID, 'webfrontline_email', true), 'lang' => (string) get_user_meta($u->ID, 'webfrontline_lang', true)]; }
function webfrontline_rank_row($x) { return ['id' => wcq_uid($x->ID), 'username' => $x->user_login, 'avatar' => wcq_avatar_of($x->ID)] + wcq_stats($x->ID); }
function webfrontline_read_body($max = 65536) {
    $raw = file_get_contents('php://input', false, null, 0, $max + 1);
    if ($raw === false || strlen($raw) > $max) return null;
    $b = json_decode($raw === '' ? '{}' : $raw, true);
    return is_array($b) ? $b : null;
}
// giocatori: tutti i "Giocatore WebFrontline" più gli altri utenti del sito che hanno usato il gioco
function webfrontline_game_users() {
    $a = get_users(['role' => WEBFRONTLINE_ROLE, 'number' => 1000, 'fields' => ['ID', 'user_login']]);
    $b = get_users(['meta_key' => 'webfrontline_last', 'number' => 1000, 'fields' => ['ID', 'user_login']]);
    $all = [];
    foreach (array_merge($a, $b) as $x) $all[(int) $x->ID] = $x;
    return array_values($all);
}
function webfrontline_favs($id) { $f = wcq_umeta($id, 'webfrontline_favs'); return is_array($f) ? $f : []; }

function webfrontline_api($route) {
    $method = isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET';
    webfrontline_mail_flush();
    if ($route === 'sync') return wcq_sync_request();
    // le richieste che modificano dati devono arrivare dalla pagina stessa
    if ($method !== 'GET' && !wcq_origin_ok()) return webfrontline_json(403, ['error' => 'Origine non consentita']);
    $limKey = 'webfrontline_rl_' . md5(webfrontline_ip());
    $fails = (int) get_transient($limKey);
    $tooMany = function () { return webfrontline_json(429, ['error' => 'Troppi tentativi: riprova tra qualche minuto.']); };
    $fail = function () use ($limKey, $fails) { set_transient($limKey, $fails + 1, 10 * MINUTE_IN_SECONDS); };

    if ($route === 'ice' && $method === 'GET') {
        if (!is_user_logged_in()) return webfrontline_json(401, ['error' => 'Non autenticato']);
        return webfrontline_json(200, ['ice' => webfrontline_opt('p2p') ? webfrontline_ice_players() : []]);
    }
    if ($route === 'config' && $method === 'GET') {
        $rt = webfrontline_opt('fast') ? (string) wp_parse_url(plugins_url('rt.php', __FILE__), PHP_URL_PATH) : '';
        return webfrontline_json(200, ['registration' => webfrontline_reg_mode(), 'build' => wcq_build(), 'rt' => $rt,
            'privacy' => ['owner' => (string) webfrontline_opt('p_owner'), 'email' => (string) webfrontline_opt('p_email'), 'p2p' => (bool) webfrontline_opt('p2p'),
                'turn' => webfrontline_has_turn(), 'cloudflare' => (bool) (webfrontline_opt('cf_key') && webfrontline_opt('cf_token'))],
            'donate' => webfrontline_donate(), 'mail' => true, 'p2p' => (bool) webfrontline_opt('p2p')]);
    }
    if ($route === 'me' && $method === 'GET') { $u = webfrontline_current_user(); return webfrontline_json(200, ['user' => $u ? webfrontline_me_json($u) : null]); }

    if (($route === 'register' || $route === 'login') && $method === 'POST') {
        if ($fails >= 8) return $tooMany();
        $b = webfrontline_read_body();
        if (!$b) return webfrontline_json(400, ['error' => 'Richiesta non valida']);
        $username = trim(wcq_str(isset($b['username']) ? $b['username'] : '', 60));
        $password = is_string(isset($b['password']) ? $b['password'] : null) ? $b['password'] : '';
        if ($route === 'register') {
            $mode = webfrontline_reg_mode();
            if ($mode === 'closed') return webfrontline_json(403, ['error' => 'Le registrazioni sono chiuse.']);
            $code = '';
            if ($mode === 'invite') {
                $code = webfrontline_norm_code(isset($b['invite']) ? $b['invite'] : '');
                $all = webfrontline_invites();
                if (!$code || !isset($all[$code]) || webfrontline_invite_state($all[$code]) !== 'attivo') { $fail(); return webfrontline_json(403, ['error' => 'Codice di invito non valido, scaduto o già usato.']); }
            }
            if (!preg_match('/^[A-Za-z0-9_.-]{3,20}$/', $username)) return webfrontline_json(400, ['error' => 'Il nome utente deve avere 3–20 caratteri: lettere, numeri, punto, trattino o trattino basso.']);
            if (strlen($password) < 8 || strlen($password) > 200) return webfrontline_json(400, ['error' => 'La password deve avere almeno 8 caratteri.']);
            if (username_exists($username)) return webfrontline_json(409, ['error' => 'Questo nome utente è già in uso.']);
            if (empty($b['privacy'])) return webfrontline_json(400, ['error' => 'Per registrarti devi accettare l’informativa privacy e le regole d’uso.']);
            $email = trim(wcq_str(isset($b['email']) ? $b['email'] : '', 254));
            if (!webfrontline_valid_email($email)) return webfrontline_json(400, ['error' => 'Indirizzo email non valido (puoi anche lasciarlo vuoto).']);
            $fail(); // limita anche le registrazioni a raffica
            $uid = wp_insert_user(['user_login' => $username, 'user_pass' => $password, 'display_name' => $username, 'role' => WEBFRONTLINE_ROLE]);
            if (is_wp_error($uid)) return webfrontline_json(400, ['error' => 'Impossibile creare l’account.']);
            update_user_meta($uid, 'show_admin_bar_front', 'false');
            update_user_meta($uid, 'webfrontline_privacy', gmdate('c'));
            if ($email !== '') update_user_meta($uid, 'webfrontline_email', $email);
            $av = isset($b['avatar']) && is_string($b['avatar']) && preg_match('/^[a-z0-9_-]{1,20}$/', $b['avatar']) ? $b['avatar'] : '';
            if ($av !== '') update_user_meta($uid, 'webfrontline_avatar', $av);
            if ($code) { // segna l'invito come usato
                $all = webfrontline_invites();
                if (isset($all[$code])) { $all[$code]['used'] = (int) $all[$code]['used'] + 1; $all[$code]['users'][] = $username; webfrontline_save_invites($all); }
                update_user_meta($uid, 'webfrontline_invite', $code);
            }
            return webfrontline_json(200, ['user' => webfrontline_me_json(get_userdata($uid))], webfrontline_new_session($uid));
        }
        $u = wp_authenticate($username, $password);
        if (is_wp_error($u)) { $fail(); return webfrontline_json(401, ['error' => 'Nome utente o password errati.']); }
        delete_transient($limKey);
        return webfrontline_json(200, ['user' => webfrontline_me_json($u)], webfrontline_new_session($u->ID));
    }
    // password dimenticata: se l'account ha un'email arriva un link valido 1 ora (la risposta è sempre la stessa)
    if ($route === 'password/forgot' && $method === 'POST') {
        if ($fails >= 8) return $tooMany();
        $fail();   // conta come tentativo: niente raffiche di email
        $b = webfrontline_read_body();
        $u = is_array($b) ? get_user_by('login', trim(wcq_str(isset($b['username']) ? $b['username'] : '', 60))) : false;
        $email = $u ? (string) get_user_meta($u->ID, 'webfrontline_email', true) : '';
        if ($u && $email !== '' && !array_diff((array) $u->roles, [WEBFRONTLINE_ROLE])) {
            $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
            update_user_meta($u->ID, 'webfrontline_reset_hash', hash('sha256', $token));
            update_user_meta($u->ID, 'webfrontline_reset_exp', time() + HOUR_IN_SECONDS);
            $link = add_query_arg('reset', $token, home_url(webfrontline_base_path()));
            $lang = isset($b['lang']) && wcq_lang_ok($b['lang']) ? $b['lang'] : (string) get_user_meta($u->ID, 'webfrontline_lang', true);   // lingua della pagina, altrimenti dell'account
            webfrontline_mail($email, wcq_mail_tx($lang, 'resetSubject'), wcq_mail_tx($lang, 'resetText', ['name' => $u->user_login, 'link' => $link]));
        }
        return webfrontline_json(200, ['ok' => true]);
    }
    if ($route === 'password/reset' && $method === 'POST') {
        if ($fails >= 8) return $tooMany();
        $b = webfrontline_read_body();
        $token = is_array($b) && is_string(isset($b['token']) ? $b['token'] : null) ? $b['token'] : '';
        $pw = is_array($b) && is_string(isset($b['password']) ? $b['password'] : null) ? $b['password'] : '';
        $found = $token === '' ? [] : get_users(['meta_key' => 'webfrontline_reset_hash', 'meta_value' => hash('sha256', $token), 'number' => 1]);
        $u = $found ? $found[0] : null;
        if (!$u || (int) get_user_meta($u->ID, 'webfrontline_reset_exp', true) < time()) { $fail(); return webfrontline_json(400, ['error' => 'Il link non è valido o è scaduto: chiedine uno nuovo.']); }
        if (strlen($pw) < 8 || strlen($pw) > 200) return webfrontline_json(400, ['error' => 'La password deve avere almeno 8 caratteri.']);
        wp_set_password($pw, $u->ID);
        delete_user_meta($u->ID, 'webfrontline_reset_hash'); delete_user_meta($u->ID, 'webfrontline_reset_exp');
        update_user_meta($u->ID, 'webfrontline_sgen', wcq_sgen($u->ID) + 1);   // fuori da tutti i dispositivi
        return webfrontline_json(200, ['ok' => true, 'username' => $u->user_login]);
    }
    if ($route === 'logout' && $method === 'POST') {
        if (!empty($_COOKIE['wcq_session'])) delete_transient('webfrontline_s_' . hash('sha256', (string) $_COOKIE['wcq_session']));
        return webfrontline_json(200, ['ok' => true], ['', time() - 3600]);
    }

    // da qui in poi serve un account
    $u = webfrontline_current_user();
    if (!$u) return webfrontline_json(401, ['error' => 'Serve un account: accedi o registrati.']);
    $id = (int) $u->ID;
    if ($route === 'players' && $method === 'GET') {
        $favs = array_flip(webfrontline_favs($id)); $map = wcq_online_map(); $out = [];
        foreach (webfrontline_game_users() as $x) {
            $me = (int) $x->ID === $id;
            $on = !$me && wcq_umeta($x->ID, 'webfrontline_online_hidden') ? null : wcq_is_online($x->ID, $map);
            $out[] = ['id' => wcq_uid($x->ID), 'username' => $x->user_login, 'avatar' => wcq_avatar_of($x->ID), 'online' => $on, 'me' => $me, 'fav' => isset($favs[wcq_uid($x->ID)])] + ($on ? wcq_status_of($x->ID) : []);
        }
        usort($out, function ($a, $b) { return strcasecmp($a['username'], $b['username']); });
        return webfrontline_json(200, ['players' => $out]);
    }
    if ($route === 'ranking' && $method === 'GET') {
        $rows = [];
        foreach (get_users(['meta_key' => 'webfrontline_stats', 'number' => 1000, 'fields' => ['ID', 'user_login']]) as $x) {
            if (wcq_umeta($x->ID, 'webfrontline_rank_hidden')) continue;
            $row = webfrontline_rank_row($x);
            if ($row['games'] > 0) $rows[] = $row;
        }
        usort($rows, function ($a, $b) { return $b['pts'] - $a['pts'] ?: ($b['wins'] - $a['wins'] ?: strcasecmp($a['username'], $b['username'])); });
        return webfrontline_json(200, ['rows' => array_slice($rows, 0, 500), 'me' => webfrontline_rank_row($u) + ['hidden' => (bool) wcq_umeta($id, 'webfrontline_rank_hidden')]]);
    }
    // salvataggi sull'account: la partita in corso («current») e gli slot («slots»); vince la copia più recente
    if ($route === 'data') {
        $get = function ($k) use ($id) { $v = json_decode((string) get_user_meta($id, 'webfrontline_save_' . $k, true), true); return is_array($v) && isset($v['at']) ? $v : null; };
        if ($method === 'GET') { $d = []; foreach (['current', 'slots'] as $k) { $v = $get($k); if ($v) $d[$k] = $v; } return webfrontline_json(200, ['data' => (object) $d]); }
        $b = webfrontline_read_body(1501024);
        if (!is_array($b)) return webfrontline_json(413, ['error' => 'Salvataggio troppo grande']);
        $k = isset($b['key']) ? $b['key'] : ''; $at = isset($b['at']) && is_numeric($b['at']) ? (int) floor($b['at']) : 0;
        if (!in_array($k, ['current', 'slots'], true) || $at <= 0) return webfrontline_json(400, ['error' => 'Richiesta non valida']);
        $old = $get($k);
        if ($old && $old['at'] > $at) return webfrontline_json(200, ['ok' => false, 'data' => [$k => $old]]);
        update_user_meta($id, 'webfrontline_save_' . $k, wp_slash(wp_json_encode(['at' => $at, 'v' => isset($b['v']) ? $b['v'] : null])));
        return webfrontline_json(200, ['ok' => true]);
    }
    if ($method !== 'POST') return webfrontline_json(404, ['error' => 'Richiesta sconosciuta']);
    $b = webfrontline_read_body();
    if (!is_array($b)) return webfrontline_json(400, ['error' => 'Richiesta non valida']);
    if ($route === 'profile') {
        if (isset($b['avatar']) && is_string($b['avatar']) && preg_match('/^[a-z0-9_-]{1,20}$/', $b['avatar'])) update_user_meta($id, 'webfrontline_avatar', $b['avatar']);
        if (isset($b['rank']) && is_bool($b['rank'])) wcq_umeta_set($id, 'webfrontline_rank_hidden', $b['rank'] ? null : '1');
        if (isset($b['online']) && is_bool($b['online'])) wcq_umeta_set($id, 'webfrontline_online_hidden', $b['online'] ? null : '1');
        if (isset($b['mail']) && is_bool($b['mail'])) wcq_umeta_set($id, 'webfrontline_mail_off', $b['mail'] ? null : '1');
        if (isset($b['lang']) && wcq_lang_ok($b['lang'])) update_user_meta($id, 'webfrontline_lang', $b['lang']);
        return webfrontline_json(200, ['user' => webfrontline_me_json($u)]);
    }
    // schermaglia contro la CPU finita: vale come una partita online contro sole CPU (conta il livello più alto).
    // Il risultato lo dichiara il dispositivo, quindi ci sono dei limiti: almeno 2 minuti di gioco, una al minuto, 10 al giorno.
    if ($route === 'skirmish' && $method === 'POST') {
        $lv = isset($b['lv']) ? array_search($b['lv'], WCQ_AI, true) : false;
        if ($lv === false || !isset($b['won']) || !is_bool($b['won'])) return webfrontline_json(400, ['error' => 'Richiesta non valida']);
        $lv++;
        if ((int) ($b['ticks'] ?? 0) < 1800) return webfrontline_json(200, ['delta' => 0, 'why' => 'short', 'user' => webfrontline_me_json($u)]);
        $day = (int) floor(time() / 86400);
        $k = wcq_umeta($id, 'webfrontline_sk'); if (!is_array($k) || ($k['day'] ?? 0) !== $day) $k = ['day' => $day, 'n' => 0, 'at' => is_array($k) ? (int) ($k['at'] ?? 0) : 0];
        if (time() - $k['at'] < 60 || $k['n'] >= 10) return webfrontline_json(200, ['delta' => 0, 'why' => 'limit', 'user' => webfrontline_me_json($u)]);
        $k['at'] = time(); $k['n']++; wcq_umeta_set($id, 'webfrontline_sk', $k);
        $st = wcq_stats($id); $base = $lv * 3 + 2; $before = $st['pts'];
        $st['games']++;
        if ($b['won']) { $st['wins']++; $st['pts'] += $base; } else { $st['losses']++; $st['pts'] = max(0, $st['pts'] - (int) round($base / 2)); }
        wcq_umeta_set($id, 'webfrontline_stats', $st);
        return webfrontline_json(200, ['delta' => $st['pts'] - $before, 'user' => webfrontline_me_json($u)]);
    }
    // email dell'account: facoltativa, si cambia confermando con la password ('' = toglierla)
    if ($route === 'account/email') {
        if ($fails >= 8) return $tooMany();
        if (!wp_check_password(is_string(isset($b['password']) ? $b['password'] : null) ? $b['password'] : '', $u->user_pass, $id)) { $fail(); return webfrontline_json(403, ['error' => 'Password sbagliata.']); }
        $email = trim(wcq_str(isset($b['email']) ? $b['email'] : '', 254));
        if (!webfrontline_valid_email($email)) return webfrontline_json(400, ['error' => 'Indirizzo email non valido.']);
        if ($email === '') delete_user_meta($id, 'webfrontline_email'); else update_user_meta($id, 'webfrontline_email', $email);
        return webfrontline_json(200, ['user' => webfrontline_me_json($u)]);
    }
    if ($route === 'friend') {   // preferiti: la stella accanto a un giocatore
        $fid = wcq_str(isset($b['id']) ? $b['id'] : '', 30); $other = wcq_wpid($fid);
        if (!$other || $other === $id || !get_userdata($other)) return webfrontline_json(404, ['error' => 'Giocatore non trovato']);
        $favs = array_values(array_diff(webfrontline_favs($id), [$fid]));
        if (!empty($b['on'])) { if (count($favs) >= 200) return webfrontline_json(400, ['error' => 'Hai raggiunto il numero massimo di amici.']); $favs[] = $fid; }
        update_user_meta($id, 'webfrontline_favs', $favs);
        return webfrontline_json(200, ['ok' => true, 'fav' => !empty($b['on'])]);
    }
    if ($route === 'account/password' || $route === 'account/delete') {
        if ($fails >= 8) return $tooMany();
        $old = is_string(isset($b[$route === 'account/delete' ? 'password' : 'old']) ? $b[$route === 'account/delete' ? 'password' : 'old'] : null) ? $b[$route === 'account/delete' ? 'password' : 'old'] : '';
        if (!wp_check_password($old, $u->user_pass, $id)) { $fail(); return webfrontline_json(403, ['error' => $route === 'account/delete' ? 'Password sbagliata' : 'Password attuale sbagliata.']); }
        if (array_diff((array) $u->roles, [WEBFRONTLINE_ROLE])) return webfrontline_json(403, ['error' => 'Questo è un account dello staff del sito: si gestisce dal pannello di WordPress.']);
        if ($route === 'account/password') {
            $pw = is_string(isset($b['password']) ? $b['password'] : null) ? $b['password'] : '';
            if (strlen($pw) < 8 || strlen($pw) > 200) return webfrontline_json(400, ['error' => 'La password deve avere almeno 8 caratteri.']);
            wp_set_password($pw, $id);
            update_user_meta($id, 'webfrontline_sgen', wcq_sgen($id) + 1);   // fuori dagli altri dispositivi
            return webfrontline_json(200, ['ok' => true], webfrontline_new_session($id));
        }
        // eliminazione dell'account (diritto alla cancellazione): si lascia la stanza e spariscono tutti i dati
        $ctx = ['id' => $id, 'uid' => wcq_uid($id), 'name' => $u->user_login, 'now' => wcq_ms(), 'out' => [], 'r' => null, 'lock' => null, 'fresh' => false];
        wcq_leave_current($ctx);
        if (!empty($_COOKIE['wcq_session'])) delete_transient('webfrontline_s_' . hash('sha256', (string) $_COOKIE['wcq_session']));
        delete_transient('webfrontline_inv_' . $id); delete_transient('webfrontline_dc_' . $id);
        if (wcq_lock('on')) { wp_cache_delete('webfrontline_online', 'options'); $m = wcq_online_map(); unset($m[$id]); update_option('webfrontline_online', $m, false); wcq_unlock('on'); }
        require_once ABSPATH . 'wp-admin/includes/user.php';
        wp_delete_user($id);   // con l'utente spariscono anche i suoi metadati (avatar, amici, punti)
        return webfrontline_json(200, ['ok' => true], ['', time() - 3600]);
    }
    return webfrontline_json(404, ['error' => 'Richiesta sconosciuta']);
}

/* ---------------------------------------------------------------------------
 * Pannello: Impostazioni → WebFrontline
 * ------------------------------------------------------------------------- */
/* ---------- collegamento diretto tra i giocatori (WebRTC): server STUN/TURN ---------- */
function webfrontline_ice() {
    $ice = json_decode((string) webfrontline_opt('ice'), true);
    return is_array($ice) && $ice ? $ice : [['urls' => 'stun:stun.cloudflare.com:3478']];
}
function webfrontline_has_turn() { return (webfrontline_opt('cf_key') && webfrontline_opt('cf_token')) || strpos((string) webfrontline_opt('ice'), 'turn') !== false; }
// per chi ha fatto l'accesso: con Cloudflare credenziali TURN temporanee (24 h, rinnovate ogni 12 h); il token resta sul sito
function webfrontline_ice_players() {
    $key = trim((string) webfrontline_opt('cf_key')); $token = trim((string) webfrontline_opt('cf_token'));
    if ($key === '' || $token === '') return webfrontline_ice();
    $cached = get_transient('webfrontline_cf_ice');
    if (is_array($cached) && $cached) return $cached;
    $r = wp_remote_post('https://rtc.live.cloudflare.com/v1/turn/keys/' . rawurlencode($key) . '/credentials/generate-ice-servers', [
        'timeout' => 8, 'headers' => ['Authorization' => 'Bearer ' . $token, 'Content-Type' => 'application/json'], 'body' => wp_json_encode(['ttl' => 86400]),
    ]);
    $b = is_wp_error($r) ? null : json_decode(wp_remote_retrieve_body($r), true);
    $list = [];
    if (is_array($b) && isset($b['iceServers'])) {
        $servers = isset($b['iceServers']['urls']) ? [$b['iceServers']] : $b['iceServers'];
        foreach ((array) $servers as $x) {
            if (!is_array($x) || empty($x['urls'])) continue;
            // i browser bloccano la porta 53: si tolgono quegli indirizzi
            $x['urls'] = array_values(array_filter((array) $x['urls'], function ($u) { return !preg_match('/:53(\?|$)/', (string) $u); }));
            if ($x['urls']) $list[] = $x;
        }
    }
    $code = is_wp_error($r) ? 0 : (int) wp_remote_retrieve_response_code($r);
    if (($code !== 200 && $code !== 201) || !$list) return webfrontline_ice();
    set_transient('webfrontline_cf_ice', $list, 12 * HOUR_IN_SECONDS);
    return $list;
}

add_action('admin_menu', function () {
    add_options_page('WebFrontline', 'WebFrontline', 'manage_options', 'webfrontline', 'webfrontline_settings_page');
});
add_action('admin_init', function () {
    register_setting('webfrontline', 'webfrontline_settings', ['sanitize_callback' => function ($in) {
        $slug = sanitize_title(isset($in['slug']) ? $in['slug'] : 'webfrontline');
        if ($slug === '' || in_array($slug, ['wp-admin', 'wp-content', 'wp-includes', 'wp-json', 'feed'], true)) $slug = 'webfrontline';
        $reg = isset($in['reg']) && in_array($in['reg'], ['open', 'invite', 'closed'], true) ? $in['reg'] : 'open';
        // ponte TURN: il token non viene mai rimostrato (campo vuoto = resta quello salvato; si cancella svuotando il Token ID)
        $ice = trim(isset($in['ice']) ? (string) $in['ice'] : ''); $iceOk = $ice === '' || is_array(json_decode($ice, true));
        if (!$iceOk) add_settings_error('webfrontline_settings', 'ice', 'Server STUN/TURN: il testo non è un JSON valido, ignorato.');
        $cfKey = preg_replace('/[^A-Za-z0-9_\-]/', '', isset($in['cf_key']) ? (string) $in['cf_key'] : '');
        $cfToken = trim(isset($in['cf_token']) ? (string) $in['cf_token'] : '');
        if ($cfToken === '') $cfToken = (string) webfrontline_opt('cf_token');
        if ($cfKey === '') $cfToken = '';
        delete_transient('webfrontline_cf_ice');
        return ['p2p' => empty($in['p2p']) ? 0 : 1, 'ice' => $iceOk ? $ice : '', 'cf_key' => $cfKey, 'cf_token' => $cfToken,
            'slug' => $slug, 'front' => empty($in['front']) ? 0 : 1, 'only' => empty($in['only']) ? 0 : 1, 'reg' => $reg, 'fast' => empty($in['fast']) ? 0 : 1,
            'p_owner' => sanitize_text_field(isset($in['p_owner']) ? $in['p_owner'] : ''), 'p_email' => sanitize_email(isset($in['p_email']) ? $in['p_email'] : ''),
            'donate' => (function ($d) { $d = trim((string) $d); if ($d !== '' && !preg_match('#^https://[^\s"\'<>\\\\]{4,300}$#', $d)) { add_settings_error('webfrontline_settings', 'donate', 'Link per le donazioni: deve cominciare con https://, ignorato.'); return ''; } return $d; })(isset($in['donate']) ? $in['donate'] : ''),
            'mail_from' => (function ($e) { $e = trim((string) $e); if ($e !== '' && !is_email($e)) { add_settings_error('webfrontline_settings', 'mail_from', 'Mittente delle email: indirizzo non valido, ignorato.'); return ''; } return $e; })(isset($in['mail_from']) ? $in['mail_from'] : '')];
    }]);
});
function webfrontline_settings_page() {
    if (!current_user_can('manage_options')) return;
    global $wpdb;
    $url = home_url(webfrontline_base_path());
    $players = count_users();
    $n = isset($players['avail_roles'][WEBFRONTLINE_ROLE]) ? (int) $players['avail_roles'][WEBFRONTLINE_ROLE] : 0;
    $rooms = count(wcq_all_codes());
    $online = 0; foreach (wcq_online_map() as $at) if (time() - $at < WCQ_ONLINE_MS / 1000) $online++;
    ?>
    <div class="wrap">
      <h1>WebFrontline <span style="font-size:13px;font-weight:400;color:#646970">versione <?php echo esc_html(WEBFRONTLINE_VERSION); ?></span></h1>
      <p>Il gioco è online su <a href="<?php echo esc_url($url); ?>" target="_blank" rel="noopener"><?php echo esc_html($url); ?></a> · giocatori registrati: <strong><?php echo (int) $n; ?></strong> · online adesso: <strong><?php echo (int) $online; ?></strong> · stanze aperte: <strong><?php echo (int) $rooms; ?></strong></p>
      <form method="post" action="options.php">
        <?php settings_fields('webfrontline'); ?>
        <table class="form-table" role="presentation">
          <tr><th scope="row">Home page</th>
            <td><label><input type="checkbox" name="webfrontline_settings[front]" value="1" <?php checked(webfrontline_opt('front'), 1); ?>> Il gioco si apre direttamente sull’indirizzo del sito (<code><?php echo esc_html(home_url('/')); ?></code>)</label></td></tr>
          <tr><th scope="row">Solo il gioco</th>
            <td><label><input type="checkbox" name="webfrontline_settings[only]" value="1" <?php checked(webfrontline_opt('only'), 1); ?>> Nascondi il resto del sito ai visitatori</label>
              <p class="description">Pagine, articoli, ricerche e feed portano al gioco. Chi gestisce il sito (da Collaboratore in su) e ha fatto l’accesso continua a vederli. Vale solo con il gioco come home page.</p></td></tr>
          <tr><th scope="row"><label for="wcq-slug">Indirizzo alternativo</label></th>
            <td><code><?php echo esc_html(trailingslashit(home_url())); ?></code><input id="wcq-slug" name="webfrontline_settings[slug]" value="<?php echo esc_attr(webfrontline_opt('slug')); ?>" class="regular-text" style="width:14em"><code>/</code>
              <p class="description">Usato solo se il gioco non è la home page.</p></td></tr>
          <tr><th scope="row">Registrazioni</th>
            <td><fieldset><?php $m = webfrontline_reg_mode(); ?>
              <label><input type="radio" name="webfrontline_settings[reg]" value="open" <?php checked($m, 'open'); ?>> <strong>Aperte</strong> – chiunque può creare un account dal gioco</label><br>
              <label><input type="radio" name="webfrontline_settings[reg]" value="invite" <?php checked($m, 'invite'); ?>> <strong>Solo su invito</strong> – serve un codice creato qui sotto</label><br>
              <label><input type="radio" name="webfrontline_settings[reg]" value="closed" <?php checked($m, 'closed'); ?>> <strong>Chiuse</strong> – nessun nuovo account (chi è già registrato continua a giocare)</label>
              <p class="description">I giocatori diventano utenti con ruolo «Giocatore WebFrontline»: nessun accesso al pannello di amministrazione. Se un giocatore dimentica la password puoi dargliene una nuova da Utenti.</p></fieldset></td></tr>
          <tr><th scope="row">Partite online</th>
            <td><label><input type="checkbox" name="webfrontline_settings[fast]" value="1" <?php checked(webfrontline_opt('fast'), 1); ?>> Risposta veloce durante le partite</label>
              <p class="description">In partita ogni giocatore interroga il sito cinque volte al secondo. Con la risposta veloce queste richieste passano da un file del plugin che avvia WordPress al minimo, senza tema né altri plugin: il sito lavora molto meno. Se il tuo server blocca quel file il gioco se ne accorge e usa da solo la strada normale; spegnila solo se dà problemi.</p></td></tr>
          <tr><th scope="row">Privacy: titolare</th>
            <td><p><label for="wcq-po">Nome e cognome o ragione sociale</label><br><input id="wcq-po" name="webfrontline_settings[p_owner]" value="<?php echo esc_attr(webfrontline_opt('p_owner')); ?>" class="regular-text"></p>
              <p><label for="wcq-pe">Email per le richieste sulla privacy</label><br><input id="wcq-pe" type="email" name="webfrontline_settings[p_email]" value="<?php echo esc_attr(webfrontline_opt('p_email')); ?>" class="regular-text"></p>
              <p class="description">Compaiono nell’informativa privacy che il gioco mostra e fa accettare alla registrazione.
              <?php if (!webfrontline_opt('p_owner') || !webfrontline_opt('p_email')) echo '<br><strong style="color:#d63638">Da compilare prima di aprire il sito al pubblico: senza titolare l’informativa è incompleta.</strong>'; ?></p></td></tr>
          <tr><th scope="row"><label for="wcq-don">Donazioni</label></th>
            <td><input id="wcq-don" type="url" name="webfrontline_settings[donate]" value="<?php echo esc_attr(webfrontline_opt('donate')); ?>" class="regular-text code" placeholder="https://paypal.me/tuonome">
              <p class="description">Il tuo link PayPal per le donazioni (PayPal.Me oppure il link di un pulsante «Dona»). Nel menù del gioco compare «Sostieni WebFrontline», che spiega che il gioco è gratuito e apre questo link. Vuoto = il pulsante non compare.</p></td></tr>
          <tr><th scope="row">Collegamento diretto</th>
            <td><label><input type="checkbox" name="webfrontline_settings[p2p]" value="1" <?php checked(webfrontline_opt('p2p')); ?>> Nelle partite online i dispositivi dei giocatori si collegano tra loro</label>
              <p class="description">I comandi arrivano in circa un decimo di secondo invece di mezzo secondo. Se il collegamento non riesce, la partita continua passando dal sito come prima.</p></td></tr>
          <tr><th scope="row">Ponte TURN di Cloudflare</th>
            <td><p><label for="wcq-cfk">Turn Token ID</label><br><input id="wcq-cfk" name="webfrontline_settings[cf_key]" value="<?php echo esc_attr(webfrontline_opt('cf_key')); ?>" class="regular-text code" autocomplete="off"></p>
              <p><label for="wcq-cft">API Token</label><br><input id="wcq-cft" name="webfrontline_settings[cf_token]" type="password" value="" class="regular-text code" autocomplete="new-password" placeholder="<?php echo webfrontline_opt('cf_token') ? '•••••••• salvato (lascia vuoto per non cambiarlo)' : ''; ?>"></p>
              <p class="description">Consigliato: quando due dispositivi non riescono a collegarsi direttamente (dati mobili, alcuni router) i dati passano dal ponte. Sono gli stessi due valori usati per WebSoccer: dash.cloudflare.com → Realtime → TURN Server. Il sito genera credenziali temporanee per chi ha fatto l’accesso; il token non arriva mai ai giocatori. Per disattivarlo svuota il primo campo.
              <?php if (webfrontline_opt('cf_key') && webfrontline_opt('cf_token')) { $t = webfrontline_ice_players(); $ok = false; foreach ($t as $x) if (strpos((string) wp_json_encode($x['urls']), 'turn') !== false) $ok = true; echo $ok ? '<br><strong style="color:#008a20">✔ Ponte attivo: credenziali ottenute da Cloudflare.</strong>' : '<br><strong style="color:#d63638">✘ Cloudflare non ha dato le credenziali: controlla i due valori.</strong>'; }
                    elseif (webfrontline_opt('p2p') && !webfrontline_has_turn()) echo '<br><strong style="color:#996800">Senza ponte il collegamento diretto riesce solo su alcune reti, e i giocatori della stessa partita possono vedere l’indirizzo IP l’uno dell’altro (l’informativa lo dice).</strong>'; ?></p></td></tr>
          <tr><th scope="row"><label for="wcq-ice">Server STUN/TURN</label></th>
            <td><textarea id="wcq-ice" name="webfrontline_settings[ice]" rows="2" class="large-text code" placeholder='[{"urls":"turn:turn.esempio.it:3478","username":"utente","credential":"segreto"}]'><?php echo esc_textarea(webfrontline_opt('ice')); ?></textarea>
              <p class="description">Facoltativo, in alternativa a Cloudflare: server fissi in formato JSON.</p></td></tr>
          <tr><th scope="row"><label for="wcq-mf">Mittente delle email</label></th>
            <td><input id="wcq-mf" type="email" name="webfrontline_settings[mail_from]" value="<?php echo esc_attr(webfrontline_opt('mail_from')); ?>" class="regular-text code" placeholder="info@<?php echo esc_attr(preg_replace('/^www\./', '', (string) wp_parse_url(home_url(), PHP_URL_HOST))); ?>">
              <p class="description">Le email del gioco (inviti alle partite e recupero della password) partono a nome «WebFrontline» da questo indirizzo. Vuoto = l’indirizzo predefinito di WordPress. Usa un indirizzo del dominio del sito, altrimenti i messaggi rischiano di finire nello spam.</p></td></tr>
        </table>
        <?php submit_button(); ?>
      </form>
      <p class="description">Serve un tipo di permalink diverso da «Semplice» (Impostazioni → Permalink)<?php if (!get_option('permalink_structure')) echo ' – <strong style="color:#d63638">adesso è «Semplice»: il gioco non si apre finché non lo cambi</strong>'; ?>.
        <?php if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', wcq_table())) !== wcq_table()) echo '<br><strong style="color:#d63638">Manca la tabella dei turni: disattiva e riattiva il plugin.</strong>'; ?></p>
      <?php webfrontline_invites_section(); ?>
    </div>
    <?php
}

/* ---------- sezione inviti nella pagina delle impostazioni ---------- */
function webfrontline_invites_section() {
    $inv = webfrontline_invites();
    uasort($inv, function ($a, $b) { return $b['created'] - $a['created']; });
    $new = isset($_GET['wcq_new']) ? array_filter(explode(',', sanitize_text_field(wp_unslash($_GET['wcq_new'])))) : [];
    $labels = ['attivo' => ['Attivo', '#00a32a'], 'esaurito' => ['Esaurito', '#646970'], 'scaduto' => ['Scaduto', '#996800'], 'revocato' => ['Revocato', '#d63638']];
    ?>
    <hr style="margin:28px 0 8px">
    <h2 id="inviti">Inviti</h2>
    <?php if (webfrontline_reg_mode() !== 'invite') : ?>
      <div class="notice notice-info inline"><p>Gli inviti servono quando le registrazioni sono impostate su <strong>Solo su invito</strong>.</p></div>
    <?php endif; ?>
    <?php if ($new) : ?>
      <div class="notice notice-success inline"><p>Creat<?php echo count($new) > 1 ? 'i ' . count($new) . ' inviti' : 'o 1 invito'; ?>: copia il link e mandalo a chi vuoi far giocare.</p></div>
    <?php endif; ?>
    <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="margin:12px 0 18px;display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end">
      <?php wp_nonce_field('webfrontline_invite_create'); ?>
      <input type="hidden" name="action" value="webfrontline_invite_create">
      <label>Quanti inviti<br><input type="number" name="qty" value="1" min="1" max="50" style="width:6em"></label>
      <label>Usi per invito<br><input type="number" name="max" value="1" min="0" max="1000" style="width:6em"> <span class="description">(0 = illimitati)</span></label>
      <label>Scade dopo giorni<br><input type="number" name="days" value="30" min="0" max="3650" style="width:6em"> <span class="description">(0 = mai)</span></label>
      <label>Nota<br><input type="text" name="note" maxlength="80" placeholder="Es. per Marco" style="width:16em"></label>
      <?php submit_button('Crea invito', 'primary', 'submit', false); ?>
    </form>
    <?php if (!$inv) : ?>
      <p>Nessun invito creato finora.</p>
    <?php else : ?>
    <table class="widefat striped">
      <thead><tr><th>Codice</th><th>Link da inviare</th><th>Nota</th><th>Usi</th><th>Scadenza</th><th>Stato</th><th>Usato da</th><th></th></tr></thead>
      <tbody>
      <?php foreach ($inv as $code => $x) : $st = webfrontline_invite_state($x); $link = webfrontline_invite_link($code); ?>
        <tr<?php echo in_array($code, $new, true) ? ' style="background:#edfaef"' : ''; ?>>
          <td><code style="font-size:14px"><?php echo esc_html($code); ?></code></td>
          <td><input type="text" readonly value="<?php echo esc_attr($link); ?>" style="width:100%;min-width:220px" onfocus="this.select()">
            <button type="button" class="button button-small" onclick="navigator.clipboard.writeText(this.previousElementSibling.value);this.textContent='Copiato!'">Copia</button></td>
          <td><?php echo esc_html($x['note']); ?></td>
          <td><?php echo (int) $x['used']; ?> / <?php echo $x['max'] ? (int) $x['max'] : '∞'; ?></td>
          <td><?php echo $x['expires'] ? esc_html(wp_date(get_option('date_format'), $x['expires'])) : 'mai'; ?></td>
          <td><strong style="color:<?php echo esc_attr($labels[$st][1]); ?>"><?php echo esc_html($labels[$st][0]); ?></strong></td>
          <td><?php echo $x['users'] ? esc_html(implode(', ', $x['users'])) : '–'; ?></td>
          <td style="white-space:nowrap">
            <?php foreach (($st === 'attivo' ? ['revoke' => 'Revoca'] : []) + ['delete' => 'Elimina'] as $act => $lbl) : ?>
              <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="display:inline">
                <?php wp_nonce_field('webfrontline_invite_' . $act); ?>
                <input type="hidden" name="action" value="webfrontline_invite_<?php echo esc_attr($act); ?>">
                <input type="hidden" name="code" value="<?php echo esc_attr($code); ?>">
                <button class="button button-small<?php echo $act === 'delete' ? ' button-link-delete' : ''; ?>"><?php echo esc_html($lbl); ?></button>
              </form>
            <?php endforeach; ?>
          </td>
        </tr>
      <?php endforeach; ?>
      </tbody>
    </table>
    <?php endif;
}
function webfrontline_back_to_settings($args = []) {
    wp_safe_redirect(add_query_arg($args, admin_url('options-general.php?page=webfrontline')) . '#inviti');
    exit;
}
add_action('admin_post_webfrontline_invite_create', function () {
    if (!current_user_can('manage_options')) wp_die('Permesso negato', 403);
    check_admin_referer('webfrontline_invite_create');
    $qty = max(1, min(50, (int) ($_POST['qty'] ?? 1)));
    $max = max(0, min(1000, (int) ($_POST['max'] ?? 1)));
    $days = max(0, min(3650, (int) ($_POST['days'] ?? 30)));
    $note = sanitize_text_field(wp_unslash($_POST['note'] ?? ''));
    $inv = webfrontline_invites();
    $made = [];
    for ($i = 0; $i < $qty; $i++) {
        do { $c = webfrontline_new_code(); } while (isset($inv[$c]));
        $inv[$c] = ['note' => $note, 'max' => $max, 'used' => 0, 'users' => [], 'created' => time(), 'expires' => $days ? time() + $days * DAY_IN_SECONDS : 0, 'revoked' => 0];
        $made[] = $c;
    }
    webfrontline_save_invites($inv);
    webfrontline_back_to_settings(['wcq_new' => implode(',', $made)]);
});
add_action('admin_post_webfrontline_invite_revoke', function () {
    if (!current_user_can('manage_options')) wp_die('Permesso negato', 403);
    check_admin_referer('webfrontline_invite_revoke');
    $inv = webfrontline_invites(); $c = webfrontline_norm_code(wp_unslash($_POST['code'] ?? ''));
    if (isset($inv[$c])) { $inv[$c]['revoked'] = 1; webfrontline_save_invites($inv); }
    webfrontline_back_to_settings();
});
add_action('admin_post_webfrontline_invite_delete', function () {
    if (!current_user_can('manage_options')) wp_die('Permesso negato', 403);
    check_admin_referer('webfrontline_invite_delete');
    $inv = webfrontline_invites(); $c = webfrontline_norm_code(wp_unslash($_POST['code'] ?? ''));
    unset($inv[$c]); webfrontline_save_invites($inv);
    webfrontline_back_to_settings();
});
add_filter('plugin_action_links_' . plugin_basename(__FILE__), function ($links) {
    array_unshift($links, '<a href="' . esc_url(admin_url('options-general.php?page=webfrontline')) . '">Impostazioni</a>');
    return $links;
});
