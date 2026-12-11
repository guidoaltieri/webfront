<?php
/**
 * Plugin Name: WebConquest
 * Description: Il gioco WebConquest a pagina intera: strategia in tempo reale in pixel art, con account dei giocatori, amici, sfide, classifica e partite online. La pagina del gioco non usa il tema né mostra elementi di WordPress.
 * Version: 1.0.0
 * Requires at least: 6.0
 * Requires PHP: 7.4
 * Author: WebConquest
 * License: GPL-2.0-or-later
 * Text Domain: webconquest
 */

if (!defined('ABSPATH')) exit;

define('WEBCONQUEST_DIR', __DIR__ . '/game');
define('WEBCONQUEST_VERSION', '1.0.0'); // da aggiornare insieme a "Version" qui sopra a ogni nuova versione
const WEBCONQUEST_ROLE = 'webconquest_player';
const WEBCONQUEST_DB = 1;

require_once __DIR__ . '/sync.php';

/* ---------------------------------------------------------------------------
 * Impostazioni
 * ------------------------------------------------------------------------- */
function webconquest_opt($key) {
    // di base il gioco è la home del sito e il resto del sito pubblico è nascosto
    $defaults = ['slug' => 'webconquest', 'front' => 1, 'only' => 1, 'reg' => 'open', 'fast' => 1, 'p_owner' => '', 'p_email' => ''];
    $o = get_option('webconquest_settings', []);
    return isset($o[$key]) ? $o[$key] : $defaults[$key];
}
// registrazioni: 'open' (libere), 'invite' (solo su invito), 'closed' (chiuse)
function webconquest_reg_mode() { $m = webconquest_opt('reg'); return in_array($m, ['open', 'invite', 'closed'], true) ? $m : 'open'; }

/* ---------------------------------------------------------------------------
 * Inviti
 * ------------------------------------------------------------------------- */
function webconquest_invites() { $i = get_option('webconquest_invites', []); return is_array($i) ? $i : []; }
function webconquest_save_invites($i) { update_option('webconquest_invites', $i, false); }
function webconquest_new_code() {
    $abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // senza caratteri ambigui (0/O, 1/I/L)
    $c = '';
    for ($k = 0; $k < 8; $k++) $c .= $abc[random_int(0, strlen($abc) - 1)];
    return substr($c, 0, 4) . '-' . substr($c, 4);
}
function webconquest_norm_code($c) {
    $c = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', is_scalar($c) ? (string) $c : ''));
    return strlen($c) === 8 ? substr($c, 0, 4) . '-' . substr($c, 4) : '';
}
function webconquest_invite_state($x) {
    if (!empty($x['revoked'])) return 'revocato';
    if (!empty($x['expires']) && $x['expires'] < time()) return 'scaduto';
    if (!empty($x['max']) && $x['used'] >= $x['max']) return 'esaurito';
    return 'attivo';
}
function webconquest_invite_link($code) { return add_query_arg('invito', $code, home_url(webconquest_base_path())); }

// percorso base del gioco, es. "/webconquest/" (oppure "/" se è la home del sito)
function webconquest_base_path() {
    $home = trailingslashit((string) wp_parse_url(home_url('/'), PHP_URL_PATH));
    if (webconquest_opt('front')) return $home;
    return $home . trim(webconquest_opt('slug'), '/') . '/';
}

/* ---------------------------------------------------------------------------
 * Attivazione: ruolo dei giocatori, tabella dei turni, pulizia periodica
 * ------------------------------------------------------------------------- */
function webconquest_install() {
    global $wpdb;
    add_role(WEBCONQUEST_ROLE, 'Giocatore WebConquest', []);   // nessun permesso nel pannello di amministrazione
    if (get_option('webconquest_settings') === false) add_option('webconquest_settings', ['slug' => 'webconquest', 'front' => 1, 'only' => 1, 'reg' => 'open', 'fast' => 1]);
    if (get_option('webconquest_invites') === false) add_option('webconquest_invites', [], '', false);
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
    update_option('webconquest_db', WEBCONQUEST_DB, false);
    if (!wp_next_scheduled('webconquest_sweep')) wp_schedule_event(time() + 600, 'hourly', 'webconquest_sweep');
}
register_activation_hook(__FILE__, 'webconquest_install');
register_deactivation_hook(__FILE__, function () { wp_clear_scheduled_hook('webconquest_sweep'); });
add_action('webconquest_sweep', 'wcq_sweep_all');   // stanze abbandonate: si chiudono anche se nessuno guarda l'elenco
// aggiornamento del plugin senza passare dall'attivazione: la tabella si crea al primo giro
add_action('admin_init', function () { if ((int) get_option('webconquest_db') < WEBCONQUEST_DB) webconquest_install(); });

// i giocatori non devono mai finire nel pannello di WordPress né vedere la barra in alto
add_action('admin_init', function () {
    $u = wp_get_current_user();
    if ($u && in_array(WEBCONQUEST_ROLE, (array) $u->roles, true) && !wp_doing_ajax()) { wp_safe_redirect(home_url(webconquest_base_path())); exit; }
});
add_filter('show_admin_bar', function ($show) {
    $u = wp_get_current_user();
    return ($u && in_array(WEBCONQUEST_ROLE, (array) $u->roles, true)) ? false : $show;
});

/* ---------------------------------------------------------------------------
 * Instradamento: le richieste sotto il percorso del gioco vengono servite qui,
 * prima che WordPress carichi tema, intestazioni o altro.
 * ------------------------------------------------------------------------- */
add_action('init', 'webconquest_route', 0);

// chi gestisce il sito continua a vedere tutto (anteprime, editor, pagine)
function webconquest_is_staff() { return is_user_logged_in() && current_user_can('edit_posts'); }

function webconquest_route() {
    if (is_admin() || wp_doing_ajax() || wp_doing_cron() || (defined('XMLRPC_REQUEST') && XMLRPC_REQUEST)) return;
    if (PHP_SAPI === 'cli' || (defined('WP_CLI') && WP_CLI) || empty($_SERVER['REQUEST_METHOD'])) return;   // da riga di comando (WP-CLI) il sito resta di WordPress
    if (isset($GLOBALS['pagenow']) && $GLOBALS['pagenow'] === 'wp-login.php') return;
    $uri  = isset($_SERVER['REQUEST_URI']) ? (string) $_SERVER['REQUEST_URI'] : '/';
    $path = rawurldecode((string) wp_parse_url($uri, PHP_URL_PATH));
    $base = webconquest_base_path();

    // "/webconquest" senza barra finale → "/webconquest/"
    if ($base !== '/' && $path === rtrim($base, '/')) {
        $qs = wp_parse_url($uri, PHP_URL_QUERY);
        webconquest_clean_headers();
        header('Location: ' . $base . ($qs ? '?' . $qs : ''), true, 301);
        exit;
    }
    $front = webconquest_opt('front');
    $only = $front && webconquest_opt('only') && !webconquest_is_staff();
    if (strpos($path, $base) !== 0) return;
    $rel = substr($path, strlen($base));
    $gameFile = $rel === '' || preg_match('#^(api/|js/|css/|img/|manifest\.webmanifest$|sw\.js$|favicon\.ico$)#', $rel);

    if ($front && !$gameFile) {
        if (!$only) return;                     // il resto del sito resta di WordPress
        if (strpos($rel, 'wp-') === 0) return;  // file di WordPress e dei plugin (compresa la risposta veloce rt.php)
        webconquest_clean_headers();            // "solo il gioco": ogni altro indirizzo pubblico porta al gioco
        header('Location: ' . $base, true, 302);
        exit;
    }
    // ?p=…, anteprime, ricerche: a WordPress solo se il resto del sito non è nascosto (o per lo staff)
    if ($front && $rel === '' && !empty($_GET) && !$only && (isset($_GET['p']) || isset($_GET['page_id']) || isset($_GET['preview']) || isset($_GET['s']) || isset($_GET['feed']))) return;

    webconquest_clean_headers();
    if (strpos($rel, 'api/') === 0) { webconquest_api(substr($rel, 4)); exit; }
    webconquest_static($rel === '' ? 'index.html' : $rel);
    exit;
}

// toglie le intestazioni che rivelano PHP/WordPress
function webconquest_clean_headers() {
    if (function_exists('header_remove')) { header_remove('X-Powered-By'); header_remove('X-Pingback'); header_remove('Link'); }
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: same-origin');
}

/* ---------------------------------------------------------------------------
 * File del gioco
 * ------------------------------------------------------------------------- */
function webconquest_static($rel) {
    if ($rel === 'favicon.ico') $rel = 'img/favicon.ico';
    $allowed = preg_match('#^(index\.html|manifest\.webmanifest|sw\.js|(js|css|img)/[A-Za-z0-9_.-]+)$#', $rel);
    $root = realpath(WEBCONQUEST_DIR);
    $file = $allowed ? realpath(WEBCONQUEST_DIR . '/' . $rel) : false;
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
function webconquest_json($code, $data, $cookie = null) {
    if ($cookie !== null) setcookie('wcq_session', $cookie[0], ['expires' => $cookie[1], 'path' => '/', 'secure' => is_ssl(), 'httponly' => true, 'samesite' => 'Strict']);
    wcq_out($code, $data);
}
function webconquest_ip() { return isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : '0'; }
function webconquest_new_session($uid) {
    $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    set_transient('webconquest_s_' . hash('sha256', $token), (int) $uid . ':' . wcq_sgen($uid), WCQ_SESSION_DAYS * DAY_IN_SECONDS);
    return [$token, time() + WCQ_SESSION_DAYS * DAY_IN_SECONDS];
}
function webconquest_current_user() { $id = wcq_session_user(); $u = $id ? get_userdata($id) : null; return $u ? $u : null; }
function webconquest_user_json($u) {
    return ['id' => wcq_uid($u->ID), 'username' => $u->user_login, 'avatar' => wcq_avatar_of($u->ID),
        'rank' => !wcq_umeta($u->ID, 'webconquest_rank_hidden'), 'online' => !wcq_umeta($u->ID, 'webconquest_online_hidden'), 'stats' => wcq_stats($u->ID)];
}
function webconquest_rank_row($x) { return ['id' => wcq_uid($x->ID), 'username' => $x->user_login, 'avatar' => wcq_avatar_of($x->ID)] + wcq_stats($x->ID); }
function webconquest_read_body() {
    $raw = file_get_contents('php://input', false, null, 0, 65537);
    if ($raw === false || strlen($raw) > 65536) return null;
    $b = json_decode($raw === '' ? '{}' : $raw, true);
    return is_array($b) ? $b : null;
}
// giocatori: tutti i "Giocatore WebConquest" più gli altri utenti del sito che hanno usato il gioco
function webconquest_game_users() {
    $a = get_users(['role' => WEBCONQUEST_ROLE, 'number' => 1000, 'fields' => ['ID', 'user_login']]);
    $b = get_users(['meta_key' => 'webconquest_last', 'number' => 1000, 'fields' => ['ID', 'user_login']]);
    $all = [];
    foreach (array_merge($a, $b) as $x) $all[(int) $x->ID] = $x;
    return array_values($all);
}
function webconquest_favs($id) { $f = wcq_umeta($id, 'webconquest_favs'); return is_array($f) ? $f : []; }

function webconquest_api($route) {
    $method = isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET';
    if ($route === 'sync') return wcq_sync_request();
    // le richieste che modificano dati devono arrivare dalla pagina stessa
    if ($method !== 'GET' && !wcq_origin_ok()) return webconquest_json(403, ['error' => 'Origine non consentita']);
    $limKey = 'webconquest_rl_' . md5(webconquest_ip());
    $fails = (int) get_transient($limKey);
    $tooMany = function () { return webconquest_json(429, ['error' => 'Troppi tentativi: riprova tra qualche minuto.']); };
    $fail = function () use ($limKey, $fails) { set_transient($limKey, $fails + 1, 10 * MINUTE_IN_SECONDS); };

    if ($route === 'config' && $method === 'GET') {
        $rt = webconquest_opt('fast') ? (string) wp_parse_url(plugins_url('rt.php', __FILE__), PHP_URL_PATH) : '';
        return webconquest_json(200, ['registration' => webconquest_reg_mode(), 'build' => wcq_build(), 'rt' => $rt,
            'privacy' => ['owner' => (string) webconquest_opt('p_owner'), 'email' => (string) webconquest_opt('p_email')]]);
    }
    if ($route === 'me' && $method === 'GET') { $u = webconquest_current_user(); return webconquest_json(200, ['user' => $u ? webconquest_user_json($u) : null]); }

    if (($route === 'register' || $route === 'login') && $method === 'POST') {
        if ($fails >= 8) return $tooMany();
        $b = webconquest_read_body();
        if (!$b) return webconquest_json(400, ['error' => 'Richiesta non valida']);
        $username = trim(wcq_str(isset($b['username']) ? $b['username'] : '', 60));
        $password = is_string(isset($b['password']) ? $b['password'] : null) ? $b['password'] : '';
        if ($route === 'register') {
            $mode = webconquest_reg_mode();
            if ($mode === 'closed') return webconquest_json(403, ['error' => 'Le registrazioni sono chiuse.']);
            $code = '';
            if ($mode === 'invite') {
                $code = webconquest_norm_code(isset($b['invite']) ? $b['invite'] : '');
                $all = webconquest_invites();
                if (!$code || !isset($all[$code]) || webconquest_invite_state($all[$code]) !== 'attivo') { $fail(); return webconquest_json(403, ['error' => 'Codice di invito non valido, scaduto o già usato.']); }
            }
            if (!preg_match('/^[A-Za-z0-9_.-]{3,20}$/', $username)) return webconquest_json(400, ['error' => 'Il nome utente deve avere 3–20 caratteri: lettere, numeri, punto, trattino o trattino basso.']);
            if (strlen($password) < 8 || strlen($password) > 200) return webconquest_json(400, ['error' => 'La password deve avere almeno 8 caratteri.']);
            if (username_exists($username)) return webconquest_json(409, ['error' => 'Questo nome utente è già in uso.']);
            if (empty($b['privacy'])) return webconquest_json(400, ['error' => 'Per registrarti devi accettare l’informativa privacy e le regole d’uso.']);
            $fail(); // limita anche le registrazioni a raffica
            $uid = wp_insert_user(['user_login' => $username, 'user_pass' => $password, 'display_name' => $username, 'role' => WEBCONQUEST_ROLE]);
            if (is_wp_error($uid)) return webconquest_json(400, ['error' => 'Impossibile creare l’account.']);
            update_user_meta($uid, 'show_admin_bar_front', 'false');
            update_user_meta($uid, 'webconquest_privacy', gmdate('c'));
            $av = isset($b['avatar']) && is_string($b['avatar']) && preg_match('/^[a-z0-9_-]{1,20}$/', $b['avatar']) ? $b['avatar'] : '';
            if ($av !== '') update_user_meta($uid, 'webconquest_avatar', $av);
            if ($code) { // segna l'invito come usato
                $all = webconquest_invites();
                if (isset($all[$code])) { $all[$code]['used'] = (int) $all[$code]['used'] + 1; $all[$code]['users'][] = $username; webconquest_save_invites($all); }
                update_user_meta($uid, 'webconquest_invite', $code);
            }
            return webconquest_json(200, ['user' => webconquest_user_json(get_userdata($uid))], webconquest_new_session($uid));
        }
        $u = wp_authenticate($username, $password);
        if (is_wp_error($u)) { $fail(); return webconquest_json(401, ['error' => 'Nome utente o password errati.']); }
        delete_transient($limKey);
        return webconquest_json(200, ['user' => webconquest_user_json($u)], webconquest_new_session($u->ID));
    }
    if ($route === 'logout' && $method === 'POST') {
        if (!empty($_COOKIE['wcq_session'])) delete_transient('webconquest_s_' . hash('sha256', (string) $_COOKIE['wcq_session']));
        return webconquest_json(200, ['ok' => true], ['', time() - 3600]);
    }

    // da qui in poi serve un account
    $u = webconquest_current_user();
    if (!$u) return webconquest_json(401, ['error' => 'Serve un account: accedi o registrati.']);
    $id = (int) $u->ID;
    if ($route === 'players' && $method === 'GET') {
        $favs = array_flip(webconquest_favs($id)); $map = wcq_online_map(); $out = [];
        foreach (webconquest_game_users() as $x) {
            $me = (int) $x->ID === $id;
            $on = !$me && wcq_umeta($x->ID, 'webconquest_online_hidden') ? null : wcq_is_online($x->ID, $map);
            $out[] = ['id' => wcq_uid($x->ID), 'username' => $x->user_login, 'avatar' => wcq_avatar_of($x->ID), 'online' => $on, 'me' => $me, 'fav' => isset($favs[wcq_uid($x->ID)])] + ($on ? wcq_status_of($x->ID) : []);
        }
        usort($out, function ($a, $b) { return strcasecmp($a['username'], $b['username']); });
        return webconquest_json(200, ['players' => $out]);
    }
    if ($route === 'ranking' && $method === 'GET') {
        $rows = [];
        foreach (get_users(['meta_key' => 'webconquest_stats', 'number' => 1000, 'fields' => ['ID', 'user_login']]) as $x) {
            if (wcq_umeta($x->ID, 'webconquest_rank_hidden')) continue;
            $row = webconquest_rank_row($x);
            if ($row['games'] > 0) $rows[] = $row;
        }
        usort($rows, function ($a, $b) { return $b['pts'] - $a['pts'] ?: ($b['wins'] - $a['wins'] ?: strcasecmp($a['username'], $b['username'])); });
        return webconquest_json(200, ['rows' => array_slice($rows, 0, 500), 'me' => webconquest_rank_row($u) + ['hidden' => (bool) wcq_umeta($id, 'webconquest_rank_hidden')]]);
    }
    if ($method !== 'POST') return webconquest_json(404, ['error' => 'Richiesta sconosciuta']);
    $b = webconquest_read_body();
    if (!is_array($b)) return webconquest_json(400, ['error' => 'Richiesta non valida']);
    if ($route === 'profile') {
        if (isset($b['avatar']) && is_string($b['avatar']) && preg_match('/^[a-z0-9_-]{1,20}$/', $b['avatar'])) update_user_meta($id, 'webconquest_avatar', $b['avatar']);
        if (isset($b['rank']) && is_bool($b['rank'])) wcq_umeta_set($id, 'webconquest_rank_hidden', $b['rank'] ? null : '1');
        if (isset($b['online']) && is_bool($b['online'])) wcq_umeta_set($id, 'webconquest_online_hidden', $b['online'] ? null : '1');
        return webconquest_json(200, ['user' => webconquest_user_json($u)]);
    }
    if ($route === 'friend') {   // preferiti: la stella accanto a un giocatore
        $fid = wcq_str(isset($b['id']) ? $b['id'] : '', 30); $other = wcq_wpid($fid);
        if (!$other || $other === $id || !get_userdata($other)) return webconquest_json(404, ['error' => 'Giocatore non trovato']);
        $favs = array_values(array_diff(webconquest_favs($id), [$fid]));
        if (!empty($b['on'])) { if (count($favs) >= 200) return webconquest_json(400, ['error' => 'Hai raggiunto il numero massimo di amici.']); $favs[] = $fid; }
        update_user_meta($id, 'webconquest_favs', $favs);
        return webconquest_json(200, ['ok' => true, 'fav' => !empty($b['on'])]);
    }
    if ($route === 'account/password' || $route === 'account/delete') {
        if ($fails >= 8) return $tooMany();
        $old = is_string(isset($b[$route === 'account/delete' ? 'password' : 'old']) ? $b[$route === 'account/delete' ? 'password' : 'old'] : null) ? $b[$route === 'account/delete' ? 'password' : 'old'] : '';
        if (!wp_check_password($old, $u->user_pass, $id)) { $fail(); return webconquest_json(403, ['error' => $route === 'account/delete' ? 'Password sbagliata' : 'Password attuale sbagliata.']); }
        if (array_diff((array) $u->roles, [WEBCONQUEST_ROLE])) return webconquest_json(403, ['error' => 'Questo è un account dello staff del sito: si gestisce dal pannello di WordPress.']);
        if ($route === 'account/password') {
            $pw = is_string(isset($b['password']) ? $b['password'] : null) ? $b['password'] : '';
            if (strlen($pw) < 8 || strlen($pw) > 200) return webconquest_json(400, ['error' => 'La password deve avere almeno 8 caratteri.']);
            wp_set_password($pw, $id);
            update_user_meta($id, 'webconquest_sgen', wcq_sgen($id) + 1);   // fuori dagli altri dispositivi
            return webconquest_json(200, ['ok' => true], webconquest_new_session($id));
        }
        // eliminazione dell'account (diritto alla cancellazione): si lascia la stanza e spariscono tutti i dati
        $ctx = ['id' => $id, 'uid' => wcq_uid($id), 'name' => $u->user_login, 'now' => wcq_ms(), 'out' => [], 'r' => null, 'lock' => null, 'fresh' => false];
        wcq_leave_current($ctx);
        if (!empty($_COOKIE['wcq_session'])) delete_transient('webconquest_s_' . hash('sha256', (string) $_COOKIE['wcq_session']));
        delete_transient('webconquest_inv_' . $id); delete_transient('webconquest_dc_' . $id);
        if (wcq_lock('on')) { wp_cache_delete('webconquest_online', 'options'); $m = wcq_online_map(); unset($m[$id]); update_option('webconquest_online', $m, false); wcq_unlock('on'); }
        require_once ABSPATH . 'wp-admin/includes/user.php';
        wp_delete_user($id);   // con l'utente spariscono anche i suoi metadati (avatar, amici, punti)
        return webconquest_json(200, ['ok' => true], ['', time() - 3600]);
    }
    return webconquest_json(404, ['error' => 'Richiesta sconosciuta']);
}

/* ---------------------------------------------------------------------------
 * Pannello: Impostazioni → WebConquest
 * ------------------------------------------------------------------------- */
add_action('admin_menu', function () {
    add_options_page('WebConquest', 'WebConquest', 'manage_options', 'webconquest', 'webconquest_settings_page');
});
add_action('admin_init', function () {
    register_setting('webconquest', 'webconquest_settings', ['sanitize_callback' => function ($in) {
        $slug = sanitize_title(isset($in['slug']) ? $in['slug'] : 'webconquest');
        if ($slug === '' || in_array($slug, ['wp-admin', 'wp-content', 'wp-includes', 'wp-json', 'feed'], true)) $slug = 'webconquest';
        $reg = isset($in['reg']) && in_array($in['reg'], ['open', 'invite', 'closed'], true) ? $in['reg'] : 'open';
        return ['slug' => $slug, 'front' => empty($in['front']) ? 0 : 1, 'only' => empty($in['only']) ? 0 : 1, 'reg' => $reg, 'fast' => empty($in['fast']) ? 0 : 1,
            'p_owner' => sanitize_text_field(isset($in['p_owner']) ? $in['p_owner'] : ''), 'p_email' => sanitize_email(isset($in['p_email']) ? $in['p_email'] : '')];
    }]);
});
function webconquest_settings_page() {
    if (!current_user_can('manage_options')) return;
    global $wpdb;
    $url = home_url(webconquest_base_path());
    $players = count_users();
    $n = isset($players['avail_roles'][WEBCONQUEST_ROLE]) ? (int) $players['avail_roles'][WEBCONQUEST_ROLE] : 0;
    $rooms = count(wcq_all_codes());
    $online = 0; foreach (wcq_online_map() as $at) if (time() - $at < WCQ_ONLINE_MS / 1000) $online++;
    ?>
    <div class="wrap">
      <h1>WebConquest <span style="font-size:13px;font-weight:400;color:#646970">versione <?php echo esc_html(WEBCONQUEST_VERSION); ?></span></h1>
      <p>Il gioco è online su <a href="<?php echo esc_url($url); ?>" target="_blank" rel="noopener"><?php echo esc_html($url); ?></a> · giocatori registrati: <strong><?php echo (int) $n; ?></strong> · online adesso: <strong><?php echo (int) $online; ?></strong> · stanze aperte: <strong><?php echo (int) $rooms; ?></strong></p>
      <form method="post" action="options.php">
        <?php settings_fields('webconquest'); ?>
        <table class="form-table" role="presentation">
          <tr><th scope="row">Home page</th>
            <td><label><input type="checkbox" name="webconquest_settings[front]" value="1" <?php checked(webconquest_opt('front'), 1); ?>> Il gioco si apre direttamente sull’indirizzo del sito (<code><?php echo esc_html(home_url('/')); ?></code>)</label></td></tr>
          <tr><th scope="row">Solo il gioco</th>
            <td><label><input type="checkbox" name="webconquest_settings[only]" value="1" <?php checked(webconquest_opt('only'), 1); ?>> Nascondi il resto del sito ai visitatori</label>
              <p class="description">Pagine, articoli, ricerche e feed portano al gioco. Chi gestisce il sito (da Collaboratore in su) e ha fatto l’accesso continua a vederli. Vale solo con il gioco come home page.</p></td></tr>
          <tr><th scope="row"><label for="wcq-slug">Indirizzo alternativo</label></th>
            <td><code><?php echo esc_html(trailingslashit(home_url())); ?></code><input id="wcq-slug" name="webconquest_settings[slug]" value="<?php echo esc_attr(webconquest_opt('slug')); ?>" class="regular-text" style="width:14em"><code>/</code>
              <p class="description">Usato solo se il gioco non è la home page.</p></td></tr>
          <tr><th scope="row">Registrazioni</th>
            <td><fieldset><?php $m = webconquest_reg_mode(); ?>
              <label><input type="radio" name="webconquest_settings[reg]" value="open" <?php checked($m, 'open'); ?>> <strong>Aperte</strong> – chiunque può creare un account dal gioco</label><br>
              <label><input type="radio" name="webconquest_settings[reg]" value="invite" <?php checked($m, 'invite'); ?>> <strong>Solo su invito</strong> – serve un codice creato qui sotto</label><br>
              <label><input type="radio" name="webconquest_settings[reg]" value="closed" <?php checked($m, 'closed'); ?>> <strong>Chiuse</strong> – nessun nuovo account (chi è già registrato continua a giocare)</label>
              <p class="description">I giocatori diventano utenti con ruolo «Giocatore WebConquest»: nessun accesso al pannello di amministrazione. Se un giocatore dimentica la password puoi dargliene una nuova da Utenti.</p></fieldset></td></tr>
          <tr><th scope="row">Partite online</th>
            <td><label><input type="checkbox" name="webconquest_settings[fast]" value="1" <?php checked(webconquest_opt('fast'), 1); ?>> Risposta veloce durante le partite</label>
              <p class="description">In partita ogni giocatore interroga il sito cinque volte al secondo. Con la risposta veloce queste richieste passano da un file del plugin che avvia WordPress al minimo, senza tema né altri plugin: il sito lavora molto meno. Se il tuo server blocca quel file il gioco se ne accorge e usa da solo la strada normale; spegnila solo se dà problemi.</p></td></tr>
          <tr><th scope="row">Privacy: titolare</th>
            <td><p><label for="wcq-po">Nome e cognome o ragione sociale</label><br><input id="wcq-po" name="webconquest_settings[p_owner]" value="<?php echo esc_attr(webconquest_opt('p_owner')); ?>" class="regular-text"></p>
              <p><label for="wcq-pe">Email per le richieste sulla privacy</label><br><input id="wcq-pe" type="email" name="webconquest_settings[p_email]" value="<?php echo esc_attr(webconquest_opt('p_email')); ?>" class="regular-text"></p>
              <p class="description">Compaiono nell’informativa privacy che il gioco mostra e fa accettare alla registrazione.
              <?php if (!webconquest_opt('p_owner') || !webconquest_opt('p_email')) echo '<br><strong style="color:#d63638">Da compilare prima di aprire il sito al pubblico: senza titolare l’informativa è incompleta.</strong>'; ?></p></td></tr>
        </table>
        <?php submit_button(); ?>
      </form>
      <p class="description">Serve un tipo di permalink diverso da «Semplice» (Impostazioni → Permalink)<?php if (!get_option('permalink_structure')) echo ' – <strong style="color:#d63638">adesso è «Semplice»: il gioco non si apre finché non lo cambi</strong>'; ?>.
        <?php if ($wpdb->get_var($wpdb->prepare('SHOW TABLES LIKE %s', wcq_table())) !== wcq_table()) echo '<br><strong style="color:#d63638">Manca la tabella dei turni: disattiva e riattiva il plugin.</strong>'; ?></p>
      <?php webconquest_invites_section(); ?>
    </div>
    <?php
}

/* ---------- sezione inviti nella pagina delle impostazioni ---------- */
function webconquest_invites_section() {
    $inv = webconquest_invites();
    uasort($inv, function ($a, $b) { return $b['created'] - $a['created']; });
    $new = isset($_GET['wcq_new']) ? array_filter(explode(',', sanitize_text_field(wp_unslash($_GET['wcq_new'])))) : [];
    $labels = ['attivo' => ['Attivo', '#00a32a'], 'esaurito' => ['Esaurito', '#646970'], 'scaduto' => ['Scaduto', '#996800'], 'revocato' => ['Revocato', '#d63638']];
    ?>
    <hr style="margin:28px 0 8px">
    <h2 id="inviti">Inviti</h2>
    <?php if (webconquest_reg_mode() !== 'invite') : ?>
      <div class="notice notice-info inline"><p>Gli inviti servono quando le registrazioni sono impostate su <strong>Solo su invito</strong>.</p></div>
    <?php endif; ?>
    <?php if ($new) : ?>
      <div class="notice notice-success inline"><p>Creat<?php echo count($new) > 1 ? 'i ' . count($new) . ' inviti' : 'o 1 invito'; ?>: copia il link e mandalo a chi vuoi far giocare.</p></div>
    <?php endif; ?>
    <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>" style="margin:12px 0 18px;display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end">
      <?php wp_nonce_field('webconquest_invite_create'); ?>
      <input type="hidden" name="action" value="webconquest_invite_create">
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
      <?php foreach ($inv as $code => $x) : $st = webconquest_invite_state($x); $link = webconquest_invite_link($code); ?>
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
                <?php wp_nonce_field('webconquest_invite_' . $act); ?>
                <input type="hidden" name="action" value="webconquest_invite_<?php echo esc_attr($act); ?>">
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
function webconquest_back_to_settings($args = []) {
    wp_safe_redirect(add_query_arg($args, admin_url('options-general.php?page=webconquest')) . '#inviti');
    exit;
}
add_action('admin_post_webconquest_invite_create', function () {
    if (!current_user_can('manage_options')) wp_die('Permesso negato', 403);
    check_admin_referer('webconquest_invite_create');
    $qty = max(1, min(50, (int) ($_POST['qty'] ?? 1)));
    $max = max(0, min(1000, (int) ($_POST['max'] ?? 1)));
    $days = max(0, min(3650, (int) ($_POST['days'] ?? 30)));
    $note = sanitize_text_field(wp_unslash($_POST['note'] ?? ''));
    $inv = webconquest_invites();
    $made = [];
    for ($i = 0; $i < $qty; $i++) {
        do { $c = webconquest_new_code(); } while (isset($inv[$c]));
        $inv[$c] = ['note' => $note, 'max' => $max, 'used' => 0, 'users' => [], 'created' => time(), 'expires' => $days ? time() + $days * DAY_IN_SECONDS : 0, 'revoked' => 0];
        $made[] = $c;
    }
    webconquest_save_invites($inv);
    webconquest_back_to_settings(['wcq_new' => implode(',', $made)]);
});
add_action('admin_post_webconquest_invite_revoke', function () {
    if (!current_user_can('manage_options')) wp_die('Permesso negato', 403);
    check_admin_referer('webconquest_invite_revoke');
    $inv = webconquest_invites(); $c = webconquest_norm_code(wp_unslash($_POST['code'] ?? ''));
    if (isset($inv[$c])) { $inv[$c]['revoked'] = 1; webconquest_save_invites($inv); }
    webconquest_back_to_settings();
});
add_action('admin_post_webconquest_invite_delete', function () {
    if (!current_user_can('manage_options')) wp_die('Permesso negato', 403);
    check_admin_referer('webconquest_invite_delete');
    $inv = webconquest_invites(); $c = webconquest_norm_code(wp_unslash($_POST['code'] ?? ''));
    unset($inv[$c]); webconquest_save_invites($inv);
    webconquest_back_to_settings();
});
add_filter('plugin_action_links_' . plugin_basename(__FILE__), function ($links) {
    array_unshift($links, '<a href="' . esc_url(admin_url('options-general.php?page=webconquest')) . '">Impostazioni</a>');
    return $links;
});
