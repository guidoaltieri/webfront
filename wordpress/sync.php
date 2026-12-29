<?php
/* WebFrontline – partite online dentro WordPress: stanze, turni, presenza e sfide (POST api/sync).
 * È la copia in PHP di quello che fa server.js: SE SI CAMBIA QUI, CAMBIARE ANCHE LÌ (e viceversa).
 *
 * Questo file usa solo il nucleo di WordPress (database, opzioni, transient, metadati): così può essere caricato
 * anche da rt.php, che avvia WordPress "al minimo" (SHORTINIT) e risponde molto più in fretta. In partita ogni
 * giocatore chiama api/sync cinque volte al secondo.
 *
 * Dove stanno i dati:
 *  - stanza: opzione webfrontline_room_<CODICE> (non caricata in automatico), letta e scritta sotto lucchetto (GET_LOCK)
 *  - comandi della partita: tabella <prefisso>webfrontline_turns (codice, turno, comandi in JSON)
 *  - stanza di un giocatore: metadato webfrontline_room; presenza: opzione webfrontline_online (id => ora)
 *  - sfide ricevute e rifiuti: transient webfrontline_inv_<ID>, webfrontline_dc_<ID>
 * I turni non hanno un orologio: il turno chiuso più recente si calcola dall'ora (inizio, durata, pause); un comando
 * che arriva entra nel primo turno non ancora chiuso. Lettori e scrittori passano dallo stesso lucchetto, quindi
 * nessuno vede chiuso un turno a cui poi si aggiunge un comando. */

if (!defined('ABSPATH')) exit;

const WCQ_ONLINE_MS = 70000, WCQ_INVITE_MS = 120000, WCQ_SEAT_ON_MS = 9000, WCQ_LOBBY_OUT_MS = 45000, WCQ_GONE_MS = 120000,
    WCQ_EMPTY_MS = 180000, WCQ_PAUSE_MS = 60000, WCQ_SESSION_DAYS = 30;
const WCQ_MAP_TYPES = ['pianura', 'fiume', 'lago', 'valli'], WCQ_MAP_SIZES = ['piccola', 'media', 'grande'], WCQ_THEMES = ['temperato', 'deserto', 'inverno'];
const WCQ_AI = ['facile', 'normale', 'difficile', 'brutale'];
const WCQ_TICKS = 15, WCQ_TURN_TICKS = 2;

function wcq_ms() { return (int) round(microtime(true) * 1000); }
function wcq_str($v, $n) { return mb_substr(is_scalar($v) ? (string) $v : '', 0, $n); }
function wcq_norm_room($c) { return substr(preg_replace('/[^A-Z0-9]/', '', strtoupper(is_scalar($c) ? (string) $c : '')), 0, 5); }
function wcq_uid($id) { return 'wp' . (int) $id; }
function wcq_wpid($uid) { return is_string($uid) && strpos($uid, 'wp') === 0 ? (int) substr($uid, 2) : 0; }
function wcq_umeta($id, $k) { return get_metadata('user', (int) $id, $k, true); }
// con WordPress avviato al minimo (rt.php) le funzioni dei metadati in scrittura non sono utilizzabili: si scrive direttamente
function wcq_umeta_set($id, $k, $v) {
    global $wpdb;
    $id = (int) $id;
    if (function_exists('get_user_by')) { if ($v === null) delete_metadata('user', $id, $k); else update_metadata('user', $id, $k, $v); return; }
    $row = $wpdb->get_var($wpdb->prepare("SELECT umeta_id FROM {$wpdb->usermeta} WHERE user_id = %d AND meta_key = %s LIMIT 1", $id, $k));
    if ($v === null) { if ($row) $wpdb->delete($wpdb->usermeta, ['user_id' => $id, 'meta_key' => $k]); }
    elseif ($row) $wpdb->update($wpdb->usermeta, ['meta_value' => maybe_serialize($v)], ['umeta_id' => (int) $row]);
    else $wpdb->insert($wpdb->usermeta, ['user_id' => $id, 'meta_key' => $k, 'meta_value' => maybe_serialize($v)]);
    wp_cache_delete($id, 'user_meta');
}
/* ---------- email degli inviti: stesso testo e stessa grafica del server Node (inviteMail) ---------- */
// testi delle email nelle lingue del gioco: mail-text.json è la copia di i18n/mail.json fatta da tools/build-wp
function wcq_mail_all() { static $t = null; if ($t === null) { $t = json_decode((string) @file_get_contents(__DIR__ . '/mail-text.json'), true); if (!is_array($t) || empty($t['it'])) $t = ['it' => []]; } return $t; }
function wcq_lang_ok($l) { return is_string($l) && $l !== '' && isset(wcq_mail_all()[$l]); }
function wcq_mail_tx($lang, $k, $v = []) {
    $all = wcq_mail_all(); $t = isset($all[$lang][$k]) ? $all[$lang][$k] : (isset($all['it'][$k]) ? $all['it'][$k] : '');
    foreach ($v as $n => $x) $t = str_replace('{' . $n . '}', (string) $x, $t);
    return $t;
}
function wcq_invite_mail($from, $room, $code, $base, $lang = 'it') {
    $link = $base . (strpos($base, '?') === false ? '?' : '&') . 'partita=' . $code;
    $icon = rtrim($base, '/') . '/img/icon-192.png';
    if (!wcq_lang_ok($lang)) $lang = 'it';
    $title = wcq_mail_tx($lang, 'title', ['from' => $from]); $line = wcq_mail_tx($lang, 'line', ['room' => $room]);
    $how = wcq_mail_tx($lang, 'how'); $btn = wcq_mail_tx($lang, 'btn'); $why = wcq_mail_tx($lang, 'why');
    $text = "$title\n\n$from $line\n$how\n\n$link\n\n--\n$why\n";
    $e = function ($x) { return htmlspecialchars((string) $x, ENT_QUOTES, 'UTF-8'); };
    $font = "font-family:Inter,-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
    $html = '<!DOCTYPE html><html lang="' . $lang . '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' . $e($title) . '</title></head>
<body style="margin:0;padding:0;background:#e6e9ee">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e6e9ee"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,.12)">
<tr><td align="center" bgcolor="#1f2a3a" style="padding:34px 20px 28px;background:#1f2a3a;background-image:repeating-linear-gradient(135deg,#223046 0,#223046 26px,#1c2636 26px,#1c2636 52px);border-bottom:4px solid #e84a32">
<img src="' . $e($icon) . '" width="72" height="72" alt="" style="display:block;border:0;border-radius:16px;margin:0 auto 14px;image-rendering:pixelated">
<div style="font-family:\'Courier New\',Courier,monospace;font-size:30px;line-height:34px;font-weight:bold;letter-spacing:4px;text-shadow:3px 3px 0 #0d131c"><span style="color:#5b8fe8">WEB</span><span style="color:#e84a32">FRONTLINE</span></div>
<div style="' . $font . ';font-size:12px;line-height:18px;letter-spacing:2px;text-transform:uppercase;color:#c3cede;margin-top:8px">' . $e(wcq_mail_tx($lang, 'tag')) . '</div></td></tr>
<tr><td align="center" style="padding:30px 28px 8px;' . $font . ';color:#1e1e22">
<div style="font-size:13px;line-height:18px;letter-spacing:1.5px;text-transform:uppercase;color:#c0392b;font-weight:bold">&#9876; ' . $e(wcq_mail_tx($lang, 'kicker')) . '</div>
<h1 style="margin:10px 0 12px;font-size:23px;line-height:30px;font-weight:800;color:#1e1e22">' . $e($title) . '</h1>
<p style="margin:0 0 6px;font-size:16px;line-height:24px;color:#3d3d44"><b>' . $e($from) . '</b> ' . $e($line) . '</p>
<p style="margin:0;font-size:15px;line-height:23px;color:#6b6b73">' . $e($how) . '</p></td></tr>
<tr><td align="center" style="padding:22px 28px 8px"><a href="' . $e($link) . '" style="display:inline-block;background:#3a6ac0;color:#ffffff;' . $font . ';font-size:16px;line-height:20px;font-weight:bold;text-decoration:none;padding:14px 34px;border-radius:999px">' . $e($btn) . ' &rarr;</a></td></tr>
<tr><td align="center" style="padding:6px 28px 28px;' . $font . ';font-size:13px;line-height:20px;color:#6b6b73">' . $e(wcq_mail_tx($lang, 'code')) . ' <b style="font-family:\'Courier New\',Courier,monospace;font-size:15px;letter-spacing:2px;color:#1e1e22">' . $e($code) . '</b></td></tr>
<tr><td align="center" style="padding:16px 28px 22px;background:#f5f6f8;border-top:1px solid #e1e4e9;' . $font . ';font-size:12px;line-height:18px;color:#8a8a92">' . $e($why) . '</td></tr>
</table></td></tr></table></body></html>';
    return ['subject' => 'WebFrontline: ' . $title, 'text' => $text, 'html' => $html];
}
// contatori a tempo per non mandare troppe email (transient: funzionano anche con il caricamento minimo di WordPress)
function wcq_mail_count($k) { return (int) get_transient('webfrontline_mc_' . md5($k)); }
function wcq_mail_mark($k, $ttl) { set_transient('webfrontline_mc_' . md5($k), wcq_mail_count($k) + 1, $ttl); }
// avviso per email a chi è stato invitato: solo se ha collegato un'email, non l'ha spento e non ha il gioco aperto; pochi
// messaggi: uno all'ora dalla stessa persona, 6 al giorno a testa, 30 l'ora per chi invita.
// Con la risposta veloce (rt.php) WordPress non ha caricato la posta: l'email va in coda e parte alla prima richiesta normale.
function wcq_notify_invite($fromId, $toId, $room, $code) {
    $toId = (int) $toId; $email = (string) wcq_umeta($toId, 'webfrontline_email');
    if ($email === '' || wcq_umeta($toId, 'webfrontline_mail_off') || wcq_is_online($toId)) return false;
    $k = 'ch:' . (int) $fromId . '>' . $toId;
    if (wcq_mail_count($k) || wcq_mail_count('to:' . $toId) >= 6 || wcq_mail_count('from:' . (int) $fromId) >= 30) return false;
    wcq_mail_mark($k, 3600); wcq_mail_mark('to:' . $toId, 86400); wcq_mail_mark('from:' . (int) $fromId, 3600);
    $job = ['to' => $toId, 'from' => wcq_login($fromId), 'room' => (string) $room, 'code' => (string) $code, 'at' => time()];
    if (function_exists('webfrontline_send_invite_mail')) { webfrontline_send_invite_mail($job); return true; }
    if (!wcq_lock('mailq')) return false;
    wp_cache_delete('webfrontline_mailq', 'options');
    $q = get_option('webfrontline_mailq'); $q = is_array($q) ? $q : [];
    $q[] = $job; update_option('webfrontline_mailq', array_slice($q, -50), false);
    wcq_unlock('mailq');
    return true;
}
function wcq_avatar_of($id) { $a = wcq_umeta($id, 'webfrontline_avatar'); return $a ? (string) $a : null; }
function wcq_table() { global $wpdb; return $wpdb->prefix . 'webfrontline_turns'; }
// nome utente dall'id (senza le funzioni "pluggable" di WordPress, che con SHORTINIT non ci sono)
function wcq_login($id) {
    global $wpdb; static $c = [];
    $id = (int) $id;
    if (!isset($c[$id])) $c[$id] = (string) $wpdb->get_var($wpdb->prepare("SELECT user_login FROM {$wpdb->users} WHERE ID = %d", $id));
    return $c[$id];
}

/* ---------- sessione del gioco (cookie wcq_session, separata dal login di WordPress) ---------- */
function wcq_sgen($id) { return (int) wcq_umeta($id, 'webfrontline_sgen'); }
function wcq_session_user() {
    if (empty($_COOKIE['wcq_session'])) return 0;
    $v = get_transient('webfrontline_s_' . hash('sha256', (string) $_COOKIE['wcq_session']));
    if (!$v) return 0;
    $p = explode(':', (string) $v); $id = (int) $p[0];
    if ((int) (isset($p[1]) ? $p[1] : 0) !== wcq_sgen($id) || wcq_login($id) === '') return 0;
    return $id;
}
function wcq_origin_ok() {
    if (empty($_SERVER['HTTP_ORIGIN'])) return true;
    $host = isset($_SERVER['HTTP_HOST']) ? $_SERVER['HTTP_HOST'] : '';
    return in_array($_SERVER['HTTP_ORIGIN'], ['http://' . $host, 'https://' . $host], true);
}
function wcq_out($code, $data) {
    status_header($code); nocache_headers();
    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    echo wp_json_encode($data, JSON_UNESCAPED_UNICODE);
}
// impronta dei file del gioco: online si gioca solo con la stessa versione
function wcq_build() {
    static $b = null;
    if ($b !== null) return $b;
    $dir = __DIR__ . '/game';
    $files = array_merge([$dir . '/index.html'], glob($dir . '/js/*') ?: [], glob($dir . '/css/*') ?: []);
    sort($files);
    $parts = '';
    foreach ($files as $f) $parts .= ';' . basename($f) . ':' . @filesize($f) . ':' . @md5_file($f);
    return $b = substr(sha1($parts), 0, 10);
}

/* ---------- lucchetti e archivio delle stanze ---------- */
function wcq_lock($name) { global $wpdb; return (int) $wpdb->get_var($wpdb->prepare('SELECT GET_LOCK(%s, 4)', 'wcq_' . $wpdb->prefix . $name)) === 1; }
function wcq_unlock($name) { global $wpdb; $wpdb->query($wpdb->prepare('SELECT RELEASE_LOCK(%s)', 'wcq_' . $wpdb->prefix . $name)); }
function wcq_room_load($code) {
    if ($code === '') return null;
    wp_cache_delete('webfrontline_room_' . $code, 'options');
    $r = get_option('webfrontline_room_' . $code);
    return is_array($r) && isset($r['code']) ? $r : null;
}
function wcq_room_save($r) { unset($r['_dirty']); update_option('webfrontline_room_' . $r['code'], $r, false); }
function wcq_room_close(&$r) {
    global $wpdb;
    delete_option('webfrontline_room_' . $r['code']);
    $wpdb->delete(wcq_table(), ['code' => $r['code']]);
    foreach ($r['slots'] as $s) if (!empty($s['uid']) && wcq_umeta(wcq_wpid($s['uid']), 'webfrontline_room') === $r['code']) wcq_umeta_set(wcq_wpid($s['uid']), 'webfrontline_room', null);
    $r['_closed'] = true;
}
function wcq_all_codes() {
    global $wpdb;
    $rows = $wpdb->get_col("SELECT option_name FROM {$wpdb->options} WHERE option_name LIKE 'webfrontline\\_room\\_%' LIMIT 300");
    return array_map(function ($n) { return substr($n, strlen('webfrontline_room_')); }, $rows ?: []);
}

/* ---------- presenza ---------- */
function wcq_online_map() { $m = get_option('webfrontline_online'); return is_array($m) ? $m : []; }
function wcq_is_online($id, $map = null) {
    if ($map === null) $map = wcq_online_map();
    return isset($map[(int) $id]) && time() * 1000 - $map[(int) $id] * 1000 < WCQ_ONLINE_MS;
}
function wcq_mark_online($id) {
    if (!wcq_lock('on')) return;
    wp_cache_delete('webfrontline_online', 'options');
    $m = wcq_online_map(); $t = time();
    $m[(int) $id] = $t;
    foreach ($m as $k => $at) if ($t - $at > 600) unset($m[$k]);
    update_option('webfrontline_online', $m, false);
    wcq_unlock('on');
    if ((int) wcq_umeta($id, 'webfrontline_last') < $t - 600) wcq_umeta_set($id, 'webfrontline_last', $t);
}
// stato per l'elenco dei giocatori: nel menù, in una stanza (con il codice se ci si può entrare), in partita
function wcq_status_of($id) {
    $code = (string) wcq_umeta($id, 'webfrontline_room');
    $r = $code !== '' ? get_option('webfrontline_room_' . $code) : null;
    $i = is_array($r) ? wcq_seat($r, wcq_uid($id)) : -1;
    if ($i < 0 || empty($r['slots'][$i]['on'])) return ['st' => 'menu'];
    if ($r['state'] === 'lobby') {
        $open = false; foreach ($r['slots'] as $s) if ($s['k'] === 'open') $open = true;
        return ['st' => 'room', 'code' => empty($r['priv']) && $open ? $r['code'] : '', 'room' => $r['name']];
    }
    return ['st' => $r['state'] === 'play' && empty($r['slots'][$i]['gone']) ? 'play' : 'menu'];
}

/* ---------- stanze ---------- */
function wcq_clean_opts($o, $old = []) {
    $o = is_array($o) ? $o : [];
    $pick = function ($k, $list, $d, $num = false) use ($o, $old) {
        $v = isset($o[$k]) ? ($num ? $o[$k] + 0 : $o[$k]) : null;
        return in_array($v, $list, !$num) ? $v : (isset($old[$k]) ? $old[$k] : $d);
    };
    $flag = function ($k) use ($o, $old) { return array_key_exists($k, $o) ? !empty($o[$k]) : (isset($old[$k]) ? (bool) $old[$k] : true); };
    $seed = isset($o['seed']) && is_numeric($o['seed']) ? ((int) $o['seed']) & 0xffffffff : 0;
    return [
        'type' => $pick('type', array_merge(['casuale'], WCQ_MAP_TYPES), 'pianura'), 'size' => $pick('size', WCQ_MAP_SIZES, 'media'), 'theme' => $pick('theme', array_merge(['casuale'], WCQ_THEMES), 'temperato'),
        'credits' => $pick('credits', [2500, 5000, 10000, 20000], 5000, true), 'crates' => $flag('crates'), 'sw' => $flag('sw'), 'units' => $pick('units', ['mcv', 'base', 'army'], 'mcv'), 'fog' => $flag('fog'),
        'speed' => $pick('speed', [0.75, 1, 1.25, 1.5, 2], 1, true), 'seed' => $seed ?: (!empty($old['seed']) ? $old['seed'] : random_int(1, 0xffffffff)),
    ];
}
function wcq_slot_out($s) {
    return ['pi' => isset($s['pi']) ? $s['pi'] : null, 'gone' => !empty($s['gone']), 'k' => $s['k'], 'uid' => $s['uid'] ?: null, 'name' => (string) $s['name'], 'av' => isset($s['av']) ? $s['av'] : null, 'fac' => $s['fac'], 'color' => $s['color'], 'team' => $s['team'],
        'start' => $s['start'], 'ai' => $s['ai'], 'ready' => !empty($s['ready']), 'on' => $s['k'] !== 'human' || !empty($s['on'])];
}
function wcq_chat_out($c) { return ['from' => $c['from'], 'm' => $c['m'], 'at' => $c['at'], 'sys' => empty($c['sys']) ? 0 : 1, 'team' => !empty($c['team'])]; }
function wcq_room_out($r) {
    $chat = array_values(array_filter($r['chat'], function ($c) { return empty($c['team']); }));
    return ['code' => $r['code'], 'name' => $r['name'], 'host' => $r['host'], 'hostName' => $r['hostName'], 'state' => $r['state'], 'priv' => !empty($r['priv']), 'opts' => $r['opts'],
        'slots' => array_map('wcq_slot_out', $r['slots']), 'chat' => array_map('wcq_chat_out', array_slice($chat, -40))];
}
function wcq_room_summary($r) {
    $used = 0; $free = 0;
    foreach ($r['slots'] as $s) { if ($s['k'] === 'human' || $s['k'] === 'cpu') $used++; elseif ($s['k'] === 'open') $free++; }
    return ['code' => $r['code'], 'name' => $r['name'], 'hostName' => $r['hostName'], 'state' => $r['state'], 'used' => $used, 'free' => $free, 'opts' => ['type' => $r['opts']['type'], 'size' => $r['opts']['size']]];
}
function wcq_seat($r, $uid) { foreach ($r['slots'] as $i => $s) if ($s['k'] === 'human' && $s['uid'] === $uid) return $i; return -1; }
function wcq_free_color($r, $i) {
    $used = [];
    foreach ($r['slots'] as $j => $s) if ($j !== $i && ($s['k'] === 'human' || $s['k'] === 'cpu')) $used[$s['color']] = 1;
    for ($c = 0; $c < 8; $c++) if (!isset($used[$c])) return $c;
    return 0;
}
function wcq_add_chat(&$r, $e) { $e['id'] = ++$r['chatId']; $r['chat'][] = $e; if (count($r['chat']) > 100) array_shift($r['chat']); $r['_dirty'] = true; }
function wcq_sys_chat(&$r, $m) { wcq_add_chat($r, ['from' => '', 'm' => $m, 'at' => wcq_ms(), 'sys' => 1]); }

/* ---------- turni ---------- */
/* Di norma i turni li scandisce l'orologio del server. Con il collegamento diretto (WebRTC) li crea il dispositivo di
 * un giocatore, il «centro» (game.hub), che li manda subito agli altri e li riporta qui: il server tiene il registro
 * (hubN = ultimo turno chiuso) e riprende lui a scandire i turni se il centro sparisce o rinuncia. Come in server.js. */
function wcq_p2p() { $o = get_option('webfrontline_settings'); return !is_array($o) || !isset($o['p2p']) || $o['p2p']; }
function wcq_hub_init(&$g) { $g += ['hub' => '', 'hubN' => 0, 'hubSeen' => 0, 'hq' => [], 'wait' => null, 'hv' => 0, 'cand' => '', 'rs' => 0, 'sig' => []]; }
function wcq_last_turn($r, $now) {
    $g = $r['game'];
    if (!empty($g['hub']) || !empty($g['wait'])) return (int) $g['hubN'];
    return max(0, (int) floor((($g['pauseAt'] ?: $now) - $g['t0']) / $g['ms']));
}
// $json = un comando già in JSON; finisce nel primo turno non ancora chiuso (con il centro attivo lo sceglie lui)
function wcq_push_cmd(&$r, $json, $now) {
    if (!empty($r['game']['hub']) || !empty($r['game']['wait'])) { if (count($r['game']['hq']) < 400) { $r['game']['hq'][] = $json; $r['_dirty'] = true; } return; }
    $n = wcq_last_turn($r, $now) + 1; $r['_cmds'][$n][] = $json;
}
// chi può fare da centro: chi ospita se è in partita e collegato, altrimenti il primo giocatore collegato
function wcq_hub_cand($r) {
    if (!wcq_p2p()) return '';
    $first = '';
    foreach ($r['slots'] as $s) if ($s['k'] === 'human' && !empty($s['on']) && empty($s['gone'])) { if ($s['uid'] === $r['host']) return $s['uid']; if ($first === '') $first = $s['uid']; }
    return $first;
}
// il server riprende a scandire i turni dal turno n
function wcq_hub_resume(&$r, $n, $now) {
    $g = &$r['game'];
    $g['hub'] = ''; $g['wait'] = null; $g['hubN'] = $n; $g['rs'] = $n; $g['hv']++;
    $g['t0'] = ($g['pauseAt'] ?: $now) - $n * $g['ms'];
    foreach ($g['hq'] as $json) $r['_cmds'][$n + 1][] = $json;
    $g['hq'] = []; $r['_dirty'] = true;
}
function wcq_hub_touch(&$r, $now) {
    wcq_hub_init($r['game']);
    $g = &$r['game'];
    $cand = wcq_hub_cand($r);
    if ($cand !== $g['cand']) { $g['cand'] = $cand; $g['hv']++; $r['_dirty'] = true; }
    // il centro tace da 4 secondi, o non è più lui il candidato: si chiede a tutti fin dove sono arrivati
    if ($g['hub'] !== '' && ($now - $g['hubSeen'] > 4000 || $g['hub'] !== $cand)) {
        $g['wait'] = ['until' => $now + 2500, 'from' => $g['hubN'], 'max' => $g['hubN'], 'log' => [], 'got' => []];
        $g['hub'] = ''; $g['hv']++; $r['_dirty'] = true;
    }
    if (!empty($g['wait'])) {
        $all = true;
        foreach ($r['slots'] as $s) if ($s['k'] === 'human' && !empty($s['on']) && empty($s['gone']) && empty($g['wait']['got'][$s['uid']])) $all = false;
        if ($now >= $g['wait']['until'] || $all) {
            $w = $g['wait']; ksort($w['log']);
            foreach ($w['log'] as $n => $list) if ($n > $g['hubN'] && $n <= $w['max']) foreach ($list as $json) $r['_cmds'][$n][] = $json;
            unset($g);
            wcq_hub_resume($r, $w['max'], $now);
        }
    }
}
// comandi di un turno mandati da un dispositivo (oggetti JSON): li restituisce come testi JSON, o null se non validi
function wcq_cmd_list($list) {
    if (!is_array($list) || count($list) > 400) return null;
    $out = []; $len = 0;
    foreach ($list as $c) {
        if (!is_object($c) || !isset($c->p) || !is_int($c->p)) return null;
        $j = wp_json_encode($c, JSON_UNESCAPED_UNICODE); if ($j === false) return null;
        $len += strlen($j); $out[] = $j;
    }
    return $len < 60000 ? $out : null;
}
function wcq_flush_cmds(&$r) {
    global $wpdb;
    if (empty($r['_cmds'])) return;
    foreach ($r['_cmds'] as $n => $list) $wpdb->insert(wcq_table(), ['code' => $r['code'], 'n' => (int) $n, 'c' => '[' . implode(',', array_slice($list, 0, 400)) . ']']);
    unset($r['_cmds']);
}
// comandi dei turni (da, a] in ordine: [[n, [comandi…]], …]
function wcq_turns($code, $from, $to) {
    global $wpdb;
    $rows = $wpdb->get_results($wpdb->prepare('SELECT n, c FROM ' . wcq_table() . ' WHERE code = %s AND n > %d AND n <= %d ORDER BY n, id', $code, $from, $to));
    $out = [];
    foreach ($rows ?: [] as $row) {
        $c = json_decode($row->c); if (!is_array($c)) continue;
        $k = count($out) - 1;
        if ($k >= 0 && $out[$k][0] === (int) $row->n) $out[$k][1] = array_merge($out[$k][1], $c); else $out[] = [(int) $row->n, $c];
    }
    return $out;
}
function wcq_set_pause(&$r, $on, $by, $now) {
    $g = &$r['game'];
    if ($on === (bool) $g['pauseAt']) return;
    if ($on) { $g['pauseAt'] = $now; $g['pauseBy'] = $by; } else { $g['t0'] += $now - $g['pauseAt']; $g['pauseAt'] = 0; }
    $g['pz']++; $r['_dirty'] = true;
}

/* manutenzione di una stanza, fatta ogni volta che qualcuno la tocca: chi non si fa più sentire, pause scadute,
 * stanze vuote o troppo vecchie. Restituisce false se la stanza è stata chiusa. */
function wcq_touch_room(&$r, $now) {
    if ($r['state'] === 'lobby') {
        if ($now - $r['created'] > 6 * 3600000) { wcq_room_close($r); return false; }
        foreach ($r['slots'] as $i => $s) if ($s['k'] === 'human' && $now - $s['seen'] > WCQ_LOBBY_OUT_MS) { wcq_leave_seat($r, $i, $now); if (!empty($r['_closed'])) return false; }
    }
    foreach ($r['slots'] as $i => $s) if ($s['k'] === 'human') {
        $on = $now - $s['seen'] < WCQ_SEAT_ON_MS;
        if ($on !== !empty($s['on'])) {
            $r['slots'][$i]['on'] = $on; $r['rev']++; $r['_dirty'] = true;
            if ($r['state'] === 'play' && empty($s['gone'])) wcq_sys_chat($r, $s['name'] . ($on ? ' è rientrato.' : ' si è disconnesso: può rientrare entro 2 minuti.'));
        }
    }
    if ($r['state'] === 'lobby') return true;
    if ($r['state'] === 'play') {
        if ($r['game']['pauseAt'] && $now - $r['game']['pauseAt'] > WCQ_PAUSE_MS) wcq_set_pause($r, false, '', $r['game']['pauseAt'] + WCQ_PAUSE_MS);
        foreach ($r['slots'] as $i => $s) if ($s['k'] === 'human' && empty($s['on']) && empty($s['gone']) && $now - $s['seen'] > WCQ_GONE_MS) {
            $r['slots'][$i]['gone'] = true; $r['rev']++; $r['_dirty'] = true;
            wcq_push_cmd($r, wp_json_encode(['p' => $s['pi'], 'c' => 'drop']), $now);
        }
        if ($now - $r['game']['startedAt'] > 2 * 3600000) { wcq_room_close($r); return false; }
        wcq_hub_touch($r, $now);
    }
    $last = 0; foreach ($r['slots'] as $s) if ($s['k'] === 'human') $last = max($last, (int) $s['seen']);
    if ($now - $last > ($r['state'] === 'over' ? 600000 : WCQ_EMPTY_MS)) { wcq_room_close($r); return false; }
    return true;
}
// un giocatore lascia il suo posto (di sua volontà, oppure perché non si fa più sentire)
function wcq_leave_seat(&$r, $i, $now) {
    $s = $r['slots'][$i]; $uid = $s['uid']; $name = $s['name'];
    $r['_dirty'] = true; $r['rev']++;
    if (wcq_umeta(wcq_wpid($uid), 'webfrontline_room') === $r['code']) wcq_umeta_set(wcq_wpid($uid), 'webfrontline_room', null);
    if ($r['state'] === 'lobby') {
        $r['slots'][$i] = array_merge($s, ['k' => 'open', 'uid' => null, 'name' => '', 'av' => null, 'ready' => false, 'on' => false, 'seen' => 0]);
        if ($r['host'] === $uid) {
            $next = null; foreach ($r['slots'] as $x) if ($x['k'] === 'human') { $next = $x; break; }
            if (!$next) return wcq_room_close($r);
            $r['host'] = $next['uid']; $r['hostName'] = $next['name'];
        }
        wcq_sys_chat($r, $name . ' è uscito.');
    } else {
        $r['slots'][$i]['on'] = false; $r['slots'][$i]['seen'] = 0;
        if ($r['state'] === 'play' && empty($s['gone'])) {
            $r['slots'][$i]['gone'] = true;
            wcq_push_cmd($r, wp_json_encode(['p' => $s['pi'], 'c' => 'drop']), $now);
            wcq_sys_chat($r, $name . ' ha lasciato la partita.');
        }
    }
}

/* ---------- contesto di una richiesta: al massimo una stanza aperta (e bloccata) alla volta ---------- */
function wcq_ctx_open(&$ctx, $code) {
    wcq_ctx_close($ctx);
    if ($code === '' || !wcq_lock('r' . $code)) return false;
    $r = wcq_room_load($code);
    if (!$r) { wcq_unlock('r' . $code); return false; }
    $ctx['r'] = $r; $ctx['lock'] = $code;
    return true;
}
function wcq_ctx_close(&$ctx) {
    if ($ctx['lock'] === null) return;
    if ($ctx['r'] && empty($ctx['r']['_closed'])) { wcq_flush_cmds($ctx['r']); if (!empty($ctx['r']['_dirty'])) wcq_room_save($ctx['r']); }
    wcq_unlock('r' . $ctx['lock']);
    $ctx['r'] = null; $ctx['lock'] = null;
}
// prima di sedersi altrove si lascia il posto che si aveva
function wcq_leave_current(&$ctx, $except = '') {
    $old = (string) wcq_umeta($ctx['id'], 'webfrontline_room');
    if ($old === '' || $old === $except) return;
    if ($ctx['lock'] !== $old && !wcq_ctx_open($ctx, $old)) { wcq_umeta_set($ctx['id'], 'webfrontline_room', null); return; }
    $i = wcq_seat($ctx['r'], $ctx['uid']);
    if ($i >= 0) wcq_leave_seat($ctx['r'], $i, $ctx['now']);
    wcq_ctx_close($ctx);
    wcq_umeta_set($ctx['id'], 'webfrontline_room', null);
}
function wcq_take_seat(&$ctx, $i) {
    $r = &$ctx['r'];
    $r['slots'][$i] = array_merge($r['slots'][$i], ['k' => 'human', 'uid' => $ctx['uid'], 'name' => $ctx['name'], 'av' => wcq_avatar_of($ctx['id']), 'on' => true, 'seen' => $ctx['now']]);
    wcq_umeta_set($ctx['id'], 'webfrontline_room', $r['code']);
    $r['rev']++; $r['_dirty'] = true; $ctx['fresh'] = true;
}
function wcq_new_code() {
    $abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    do { $c = ''; for ($i = 0; $i < 5; $i++) $c .= $abc[random_int(0, strlen($abc) - 1)]; } while (get_option('webfrontline_room_' . $c) !== false);
    return $c;
}

/* ---------- messaggi del gioco ---------- */
function wcq_message(&$ctx, $m, $raw) {
    $uid = $ctx['uid']; $now = $ctx['now'];
    $t = isset($m['t']) ? (string) $m['t'] : '';
    $say = function ($x) use (&$ctx) { $ctx['out'][] = $x; };
    $err = function ($txt, $resume = 0) use ($say) { $say(['t' => 'err', 'm' => $txt, 'resume' => $resume]); };
    if ($t === 'create') {
        if (!empty($m['build']) && $m['build'] !== wcq_build()) return $err('Versione del gioco vecchia: ricarica la pagina.');
        wcq_leave_current($ctx);
        $code = wcq_new_code();
        if (!wcq_lock('r' . $code)) return $err('Server occupato: riprova.');
        $r = ['code' => $code, 'name' => wcq_str(isset($m['name']) ? $m['name'] : '', 40) ?: ('Partita di ' . $ctx['name']), 'host' => $uid, 'hostName' => $ctx['name'], 'created' => $now, 'state' => 'lobby',
            'priv' => !empty($m['priv']), 'opts' => wcq_clean_opts(isset($m['opts']) ? $m['opts'] : []), 'chat' => [], 'chatId' => 0, 'slots' => [], 'rev' => 1, 'invT' => [], 'kicked' => [], 'game' => null, 'setup' => null];
        for ($i = 0; $i < 8; $i++) $r['slots'][] = ['k' => $i === 1 ? 'cpu' : ($i < 4 ? 'open' : 'closed'), 'uid' => null, 'name' => '', 'av' => null, 'fac' => $i % 2 ? 'D' : 'C', 'color' => $i, 'team' => 0, 'start' => -1, 'ai' => 'normale', 'ready' => false, 'on' => false, 'seen' => 0];
        $ctx['r'] = $r; $ctx['lock'] = $code;
        wcq_take_seat($ctx, 0);
        return;
    }
    if ($t === 'join' || $t === 'resume') {
        $code = wcq_norm_room(isset($m['code']) ? $m['code'] : '');
        $none = $t === 'resume' ? 'Non c\'è più una partita da riprendere.' : 'Partita non trovata.';
        if (!empty($m['build']) && $m['build'] !== wcq_build()) return $err('Versione del gioco diversa: ricarica la pagina.');
        wcq_leave_current($ctx, $code);
        if ($ctx['lock'] !== $code && !wcq_ctx_open($ctx, $code)) return $err($none, $t === 'resume' ? 1 : 0);
        $r = &$ctx['r'];
        $i = wcq_seat($r, $uid);
        $back = function ($txt, $res) use (&$ctx, $err) { wcq_ctx_close($ctx); $err($txt, $res); };
        if ($r['state'] !== 'lobby') {
            if ($i >= 0 && empty($r['slots'][$i]['gone']) && $r['state'] === 'play') return wcq_take_seat($ctx, $i);   // rientro in una partita in corso
            return $back($t === 'resume' ? $none : 'La partita è già iniziata.', 1);
        }
        if ($t === 'resume') return $back($none, 1);
        if ($i >= 0) return wcq_take_seat($ctx, $i);
        if (!empty($r['kicked'][$uid])) return $back('Non puoi rientrare in questa stanza.', 0);
        $free = -1; foreach ($r['slots'] as $j => $s) if ($s['k'] === 'open') { $free = $j; break; }
        if ($free < 0) return $back('La partita è piena.', 0);
        wcq_take_seat($ctx, $free);
        $r['slots'][$free]['ready'] = false; $r['slots'][$free]['color'] = wcq_free_color($r, $free);
        wcq_sys_chat($r, $ctx['name'] . ' è entrato.');
        return;
    }
    if ($t === 'decline') {
        $code = wcq_norm_room(isset($m['code']) ? $m['code'] : '');
        $list = get_transient('webfrontline_inv_' . $ctx['id']); $list = is_array($list) ? $list : [];
        $inv = null; foreach ($list as $x) if ($x['code'] === $code) $inv = $x;
        set_transient('webfrontline_inv_' . $ctx['id'], array_values(array_filter($list, function ($x) use ($code) { return $x['code'] !== $code; })), 300);
        if ($inv) {
            $from = wcq_wpid($inv['from']);
            $d = get_transient('webfrontline_dc_' . $from); $d = is_array($d) ? $d : [];
            $d[] = ['code' => $code, 'name' => $ctx['name'], 'at' => $now];
            set_transient('webfrontline_dc_' . $from, array_slice($d, -5), 300);
        }
        return;
    }
    if ($ctx['r'] === null) { if ($t === 'leave') $say(['t' => 'left']); elseif ($t === 'invite') $err('Crea prima una stanza.'); return; }
    $r = &$ctx['r'];
    $me = wcq_seat($r, $uid);
    $host = $r['host'] === $uid; $lobby = $r['state'] === 'lobby';
    $touch = function () use (&$r) { $r['rev']++; $r['_dirty'] = true; };
    switch ($t) {
        case 'leave': if ($me >= 0) wcq_leave_seat($r, $me, $now); wcq_ctx_close($ctx); $say(['t' => 'left']); break;
        case 'priv': if ($lobby && $host) { $r['priv'] = !empty($m['v']); $touch(); } break;
        case 'slot': {
            if (!$lobby) return;
            $i = isset($m['i']) ? (int) $m['i'] : -1; if (!isset($r['slots'][$i])) return;
            $v = isset($m['set']) && is_array($m['set']) ? $m['set'] : [];
            $s = &$r['slots'][$i];
            $own = $s['k'] === 'human' && $s['uid'] === $uid;
            if ($host && !empty($v['k']) && $s['uid'] !== $uid && in_array($v['k'], ['open', 'closed', 'cpu'], true)) {
                if ($s['k'] === 'human') { $r['kicked'][$s['uid']] = 1; wcq_umeta_set(wcq_wpid($s['uid']), 'webfrontline_room', null); }
                $s = array_merge($s, ['k' => $v['k'], 'uid' => null, 'name' => '', 'av' => null, 'ready' => false, 'on' => false, 'seen' => 0]);
                if ($v['k'] === 'cpu') $s['color'] = wcq_free_color($r, $i);
            }
            if ($host || $own) {
                if (isset($v['fac']) && in_array($v['fac'], ['C', 'D', 'R'], true)) $s['fac'] = $v['fac'];
                if (isset($v['color']) && is_numeric($v['color']) && $v['color'] >= 0 && $v['color'] < 8) {
                    $c = (int) $v['color']; $taken = false;
                    foreach ($r['slots'] as $j => $x) if ($j !== $i && ($x['k'] === 'human' || $x['k'] === 'cpu') && $x['color'] === $c) $taken = true;
                    if (!$taken) $s['color'] = $c;
                }
                if (isset($v['team']) && is_numeric($v['team'])) $s['team'] = max(0, min(4, (int) $v['team']));
                if (isset($v['start']) && is_numeric($v['start'])) $s['start'] = max(-1, min(7, (int) $v['start']));
                if (isset($v['ai']) && in_array($v['ai'], WCQ_AI, true) && $s['k'] === 'cpu') $s['ai'] = $v['ai'];
                if ($own && isset($v['ready'])) $s['ready'] = !empty($v['ready']);
            }
            unset($s); $touch();
            break;
        }
        case 'opts':
            if ($lobby && $host) {
                $r['opts'] = wcq_clean_opts(isset($m['opts']) ? $m['opts'] : [], $r['opts']);
                if (!empty($m['name'])) $r['name'] = wcq_str($m['name'], 40);
                foreach ($r['slots'] as $j => $x) if ($x['uid'] !== $r['host']) $r['slots'][$j]['ready'] = false;
                $touch();
            }
            break;
        case 'chat': {
            $txt = wcq_str(isset($m['m']) ? $m['m'] : '', 200);
            if ($me < 0 || trim($txt) === '') return;
            wcq_add_chat($r, ['from' => $ctx['name'], 'm' => $txt, 'at' => $now, 'team' => !empty($m['team']) && $r['state'] === 'play', 'uid' => $uid, 'tm' => $r['slots'][$me]['team']]);
            break;
        }
        case 'start': if ($host && $lobby) wcq_start_game($ctx); break;
        case 'cmd': {
            if ($r['state'] !== 'play' || $me < 0 || !empty($r['slots'][$me]['gone'])) return;
            $cmd = is_object($raw) && isset($raw->c) && is_object($raw->c) ? $raw->c : null;
            if (!$cmd || (isset($cmd->c) && $cmd->c === 'drop')) return;
            $cmd->p = $r['slots'][$me]['pi'];
            $json = wp_json_encode($cmd, JSON_UNESCAPED_UNICODE);
            if ($json === false || strlen($json) > 4000) return;
            wcq_push_cmd($r, $json, $now);
            break;
        }
        // --- collegamento diretto: segnali per aprire il canale, e il centro che prende/lascia i turni ---
        case 'sig': {
            if (!wcq_p2p() || $r['state'] !== 'play' || $me < 0) return;
            wcq_hub_init($r['game']);
            $to = isset($m['to']) ? (string) $m['to'] : ''; $d = isset($m['d']) && is_array($m['d']) ? $m['d'] : null;
            if ($to === $uid || wcq_seat($r, $to) < 0 || !$d || strlen((string) wp_json_encode($d)) > 24000) return;
            if (!isset($r['game']['sig'][$to])) $r['game']['sig'][$to] = [];
            if (count($r['game']['sig'][$to]) < 30) { $r['game']['sig'][$to][] = ['from' => $uid, 'd' => $d]; $r['_dirty'] = true; }
            break;
        }
        case 'hubOn': {
            if ($r['state'] !== 'play') return;
            wcq_hub_touch($r, $now);
            if ($r['game']['cand'] !== $uid || $r['game']['hub'] !== '' || !empty($r['game']['wait'])) return;
            $n = wcq_last_turn($r, $now) + 1;   // il turno n si chiude qui: dal successivo li crea il centro
            $r['game']['hub'] = $uid; $r['game']['hubN'] = $n; $r['game']['hubSeen'] = $now; $r['game']['hv']++; $r['_dirty'] = true;
            $say(['t' => 'hubGo', 'n' => $n]);
            break;
        }
        case 'ht': {
            if ($r['state'] !== 'play' || empty($r['game']['hub']) || $r['game']['hub'] !== $uid) return;
            $hubN = (int) $r['game']['hubN']; $to = isset($m['n']) ? (int) $m['n'] : 0;
            $r['game']['hubSeen'] = $now; $r['_dirty'] = true;
            if ($to <= $hubN || $to > $hubN + 2000) return;
            $log = is_object($raw) && isset($raw->log) && is_array($raw->log) ? array_slice($raw->log, 0, 2000) : [];
            foreach ($log as $e) {
                if (!is_array($e) || count($e) < 2 || !is_int($e[0]) || $e[0] <= $hubN || $e[0] > $to) continue;
                $list = wcq_cmd_list($e[1]); if ($list === null) continue;
                foreach ($list as $json) $r['_cmds'][$e[0]][] = $json;
            }
            $r['game']['hubN'] = $to;
            break;
        }
        case 'hubOff': {
            if ($r['state'] !== 'play' || empty($r['game']['hub']) || $r['game']['hub'] !== $uid) return;
            wcq_hub_resume($r, (int) $r['game']['hubN'], $now);
            break;
        }
        case 'have': {
            if ($r['state'] !== 'play' || $me < 0 || empty($r['game']['wait'])) return;
            $w = &$r['game']['wait']; $n = isset($m['n']) ? (int) $m['n'] : 0;
            if ($n > $w['max'] && $n <= $w['from'] + 2000) $w['max'] = $n;
            $log = is_object($raw) && isset($raw->log) && is_array($raw->log) ? array_slice($raw->log, 0, 2000) : [];
            foreach ($log as $e) {
                if (!is_array($e) || count($e) < 2 || !is_int($e[0]) || $e[0] <= $w['from'] || isset($w['log'][$e[0]])) continue;
                $list = wcq_cmd_list($e[1]); if ($list !== null) $w['log'][$e[0]] = $list;
            }
            $w['got'][$uid] = 1; unset($w); $r['_dirty'] = true;
            wcq_hub_touch($r, $now);
            break;
        }
        case 'hash': {
            if ($r['state'] !== 'play') return;
            $n = isset($m['n']) ? (int) $m['n'] : 0; $h = isset($m['h']) ? (string) (0 + $m['h']) : '0';
            $r['game']['hashes'][$n][$uid] = $h;
            if (count(array_unique($r['game']['hashes'][$n])) > 1 && !$r['game']['desync']) $r['game']['desync'] = $n;
            foreach ($r['game']['hashes'] as $k => $x) if ($k < $n - 300) unset($r['game']['hashes'][$k]);
            $r['_dirty'] = true;
            break;
        }
        case 'pause': {
            if ($r['state'] !== 'play' || $me < 0) return;
            if (!empty($m['v'])) {
                if ($r['game']['pauseAt']) return;
                $used = isset($r['game']['pauses'][$uid]) ? (int) $r['game']['pauses'][$uid] : 0;
                if ($used >= 3) return $err('Hai già usato le tue 3 pause.');
                $r['game']['pauses'][$uid] = $used + 1;
            }
            wcq_set_pause($r, !empty($m['v']), $ctx['name'], $now);
            break;
        }
        case 'result': if ($r['state'] === 'play' || $r['state'] === 'over') wcq_result($r, $uid, $m); break;
        case 'invite': {   // sfida: l'altro la riceve al suo prossimo segnale e può entrare con un tocco
            if (!$lobby) return $err('Crea prima una stanza.');
            $oid = isset($m['id']) ? (string) $m['id'] : ''; $other = wcq_wpid($oid);
            if (!$other || $oid === $uid || wcq_login($other) === '' || wcq_seat($r, $oid) >= 0) return;
            $open = false; foreach ($r['slots'] as $x) if ($x['k'] === 'open') $open = true;
            if (!$open) return $err('Non ci sono posti liberi: aprine uno.');
            if ($now - (isset($r['invT'][$oid]) ? $r['invT'][$oid] : 0) < 10000) return $err('Invito già mandato: aspetta qualche secondo.');
            $r['invT'][$oid] = $now; unset($r['kicked'][$oid]); $r['_dirty'] = true;
            $list = get_transient('webfrontline_inv_' . $other); $list = is_array($list) ? $list : [];
            $code = $r['code'];
            $list = array_values(array_filter($list, function ($x) use ($code, $now) { return $x['code'] !== $code && $now - $x['at'] < WCQ_INVITE_MS; }));
            $list[] = ['code' => $code, 'from' => $uid, 'name' => $ctx['name'], 'av' => wcq_avatar_of($ctx['id']), 'room' => $r['name'], 'at' => $now];
            set_transient('webfrontline_inv_' . $other, array_slice($list, -5), 300);
            $hid = (bool) wcq_umeta($other, 'webfrontline_online_hidden');
            $mailed = wcq_notify_invite($ctx['id'], $other, $r['name'], $code);   // non ha il gioco aperto: lo avvisa l'email (se l'ha collegata)
            $say(['t' => 'invited', 'name' => wcq_login($other), 'online' => $hid ? null : wcq_is_online($other), 'mail' => !$hid && $mailed]);
            break;
        }
    }
}

/* ---------- partita ---------- */
function wcq_start_game(&$ctx) {
    $r = &$ctx['r'];
    $err = function ($txt) use (&$ctx) { $ctx['out'][] = ['t' => 'err', 'm' => $txt, 'resume' => 0]; };
    $playing = []; foreach ($r['slots'] as $i => $s) if ($s['k'] === 'human' || $s['k'] === 'cpu') $playing[] = $i;
    if (count($playing) < 2) return $err('Servono almeno due giocatori (anche CPU).');
    $notReady = []; $teams = [];
    foreach ($playing as $pi => $i) {
        $s = $r['slots'][$i];
        if ($s['k'] === 'human' && $s['uid'] !== $r['host'] && empty($s['ready'])) $notReady[] = $s['name'];
        $teams[$s['team'] ?: 'p' . $pi] = 1;
    }
    if ($notReady) return $err('Non sono tutti pronti: ' . implode(', ', $notReady));
    if (count($teams) < 2) return $err('Servono almeno due squadre diverse.');   // con tutte le squadre uguali non si può giocare
    $o = $r['opts']; $players = [];
    foreach ($playing as $pi => $i) {
        $s = &$r['slots'][$i];
        $s['pi'] = $pi; $s['gone'] = false;
        $fac = $s['fac'] === 'R' ? (random_int(0, 1) ? 'D' : 'C') : $s['fac'];
        $players[] = ['name' => $s['k'] === 'cpu' ? 'CPU ' . $s['ai'] : $s['name'], 'faction' => $fac, 'color' => $s['color'], 'team' => $s['team'], 'start' => $s['start'], 'ai' => $s['k'] === 'cpu' ? $s['ai'] : null, 'uid' => $s['uid'] ?: null];
        unset($s);
    }
    $pick = function ($v, $list) { return in_array($v, $list, true) ? $v : $list[random_int(0, count($list) - 1)]; };   // «Casuale» si decide all'avvio
    $r['setup'] = ['seed' => $o['seed'] ?: random_int(1, 0xffffffff), 'map' => ['type' => $pick($o['type'], WCQ_MAP_TYPES), 'size' => $o['size'], 'theme' => $pick($o['theme'], WCQ_THEMES), 'players' => count($players)],
        'players' => $players, 'opts' => ['credits' => $o['credits'], 'crates' => $o['crates'], 'sw' => $o['sw'], 'units' => $o['units'], 'fog' => $o['fog']]];
    // la partita parte fra poco più di un secondo: il tempo che tutti ricevano l'avvio
    $r['game'] = ['id' => bin2hex(random_bytes(4)), 't0' => $ctx['now'] + 1500, 'ms' => (int) round(WCQ_TURN_TICKS * 1000 / (WCQ_TICKS * $o['speed'])), 'pauseAt' => 0, 'pauseBy' => '', 'pz' => 0,
        'pauses' => [], 'hashes' => [], 'results' => [], 'startedAt' => $ctx['now'], 'desync' => 0, 'recorded' => null,
        'hub' => '', 'hubN' => 0, 'hubSeen' => 0, 'hq' => [], 'wait' => null, 'hv' => 0, 'cand' => '', 'rs' => 0, 'sig' => []];
    $r['state'] = 'play'; $r['rev']++; $r['_dirty'] = true;
    wcq_sys_chat($r, 'La partita comincia!');
}
function wcq_stats($id) {
    $s = wcq_umeta($id, 'webfrontline_stats');
    return array_merge(['games' => 0, 'wins' => 0, 'losses' => 0, 'pts' => 0], is_array($s) ? $s : []);
}
function wcq_result(&$r, $uid, $m) {
    if ($r['game']['recorded'] !== null) return;
    $w = isset($m['winners']) && is_array($m['winners']) ? array_map('intval', array_values($m['winners'])) : [];
    sort($w);
    $r['game']['results'][$uid] = wp_json_encode($w); $r['_dirty'] = true;
    $online = 0; foreach ($r['slots'] as $s) if ($s['k'] === 'human' && !empty($s['on']) && empty($s['gone'])) $online++;
    $counts = array_count_values($r['game']['results']); arsort($counts);
    $best = key($counts);
    if ($best === null || $counts[$best] < ceil($online / 2)) return;
    $r['state'] = 'over'; $r['rev']++;
    $win = json_decode($best, true) ?: [];
    $r['game']['recorded'] = $win;
    if ((wcq_ms() - $r['game']['startedAt']) / 60000 < 2) return;
    foreach ($r['slots'] as $s) {
        if ($s['k'] !== 'human' || !wcq_wpid($s['uid']) || wcq_login(wcq_wpid($s['uid'])) === '') continue;
        // avversari umani: vale di più; contro sole CPU conta il livello
        $opp = 0; $lv = 1;
        foreach ($r['slots'] as $o) {
            if ($o === $s || !($o['team'] === 0 || $o['team'] !== $s['team'])) continue;
            if ($o['k'] === 'human') $opp++; elseif ($o['k'] === 'cpu') $lv = max($lv, array_search($o['ai'], WCQ_AI, true) + 1);
        }
        $base = $opp ? 20 + 5 * ($opp - 1) : $lv * 3 + 2;
        $st = wcq_stats(wcq_wpid($s['uid']));
        $st['games']++;
        if (in_array($s['pi'], $win, true)) { $st['wins']++; $st['pts'] += $base; } else { $st['losses']++; $st['pts'] = max(0, $st['pts'] - (int) round($base / 2)); }
        wcq_umeta_set(wcq_wpid($s['uid']), 'webfrontline_stats', $st);
    }
}

/* ---------- api/sync ---------- */
function wcq_sync($id, $b, $raw) {
    $now = wcq_ms(); $uid = wcq_uid($id);
    $ctx = ['id' => (int) $id, 'uid' => $uid, 'name' => wcq_login($id), 'now' => $now, 'out' => [], 'r' => null, 'lock' => null, 'fresh' => false];
    $c0 = isset($b['cur']) && is_array($b['cur']) ? $b['cur'] : [];
    $num = function ($k) use ($c0) { return isset($c0[$k]) && is_numeric($c0[$k]) ? (int) $c0[$k] : 0; };
    $cur = ['p' => isset($c0['p']) && is_numeric($c0['p']) ? (float) $c0['p'] : 0];
    $code = wcq_norm_room(isset($b['code']) ? $b['code'] : '');
    if ($code !== '') {
        $ok = wcq_umeta($id, 'webfrontline_room') === $code && wcq_ctx_open($ctx, $code);
        $i = $ok ? wcq_seat($ctx['r'], $uid) : -1;
        if ($i < 0 || (!empty($ctx['r']['slots'][$i]['gone']) && $ctx['r']['state'] !== 'lobby')) {
            $kicked = false;
            if ($ok) { $kicked = !empty($ctx['r']['kicked'][$uid]); wcq_ctx_close($ctx); }
            else { $old = get_option('webfrontline_room_' . $code); $kicked = is_array($old) && !empty($old['kicked'][$uid]); }
            $ctx['out'][] = ['t' => 'gone', 'kicked' => $kicked];
        }
    }
    $msgs = isset($b['out']) && is_array($b['out']) ? array_slice($b['out'], 0, 80) : [];
    $rawOut = is_object($raw) && isset($raw->out) && is_array($raw->out) ? $raw->out : [];
    foreach ($msgs as $k => $m) if (is_array($m)) wcq_message($ctx, $m, isset($rawOut[$k]) ? $rawOut[$k] : null);

    $inPlay = false;
    if ($ctx['r'] !== null) {
        $r = &$ctx['r'];
        $i = wcq_seat($r, $uid);
        if ($i < 0) wcq_ctx_close($ctx);
        else {
            if ($now - $r['slots'][$i]['seen'] > 3000) { $r['slots'][$i]['seen'] = $now; $r['_dirty'] = true; }
            if (!wcq_touch_room($r, $now)) { $ctx['out'][] = ['t' => 'gone', 'kicked' => false]; wcq_ctx_close($ctx); }
            else {
                wcq_flush_cmds($r);
                $same = isset($c0['code']) && $c0['code'] === $r['code'] && !$ctx['fresh'];
                $cur += ['code' => $r['code'], 'rev' => $r['rev'], 'chat' => $r['chatId']];
                $seat = $r['slots'][$i];
                $chatSince = function ($from) use (&$ctx, $r, $seat, $uid) {
                    foreach ($r['chat'] as $c) if ($c['id'] > $from && (empty($c['team']) || $c['uid'] === $uid || ($seat['team'] && $c['tm'] === $seat['team']))) $ctx['out'][] = ['t' => 'chat'] + wcq_chat_out($c);
                };
                if ($r['state'] === 'lobby') {
                    if (!$same || $num('rev') !== $r['rev'] || !empty($c0['g'])) $ctx['out'][] = ['t' => 'room', 'room' => wcq_room_out($r)];
                    else $chatSince($num('chat'));
                } else {
                    $inPlay = true;
                    wcq_hub_init($r['game']);
                    $g = $r['game']; $last = wcq_last_turn($r, $now);
                    $cur += ['g' => $g['id'], 'turn' => $last, 'pz' => $g['pz'], 'ds' => $g['desync'] ? 1 : 0, 'rec' => $g['recorded'] !== null ? 1 : 0, 'hv' => $g['hv']];
                    if ($g['hub'] === $uid && $now - $g['hubSeen'] > 1000) { $r['game']['hubSeen'] = $now; $r['_dirty'] = true; }
                    $hubMsg = ['t' => 'hub', 'cand' => $g['cand'], 'hub' => $g['hub'], 'n' => (int) $g['hubN'], 'rs' => (int) $g['rs'], 'wait' => !empty($g['wait']) ? (int) $g['wait']['from'] : -1];
                    // segnali in arrivo per aprire il canale diretto, e comandi che il centro deve mettere in un turno
                    if (!empty($g['sig'][$uid])) { foreach ($g['sig'][$uid] as $x) $ctx['out'][] = ['t' => 'sig', 'from' => $x['from'], 'd' => $x['d']]; unset($r['game']['sig'][$uid]); $r['_dirty'] = true; }
                    if ($g['hub'] === $uid && $g['hq']) { $ctx['out'][] = ['t' => 'pc', 'c' => array_map('json_decode', $g['hq'])]; $r['game']['hq'] = []; $r['_dirty'] = true; }
                    $slots = array_map('wcq_slot_out', $r['slots']);
                    if (!$same || !isset($c0['g']) || $c0['g'] !== $g['id']) {
                        // avvio, oppure rientro: tutta la partita fin qui
                        $ctx['out'][] = ['t' => 'start', 'code' => $r['code'], 'setup' => $r['setup'], 'you' => $seat['pi'], 'speed' => $r['opts']['speed'], 'resume' => $last > 0, 'log' => wcq_turns($r['code'], 0, $last), 'n' => $last];
                        $ctx['out'][] = ['t' => 'presence', 'slots' => $slots];
                        if ($g['pauseAt']) $ctx['out'][] = ['t' => 'paused', 'v' => true, 'by' => $g['pauseBy']];
                        $ctx['out'][] = $hubMsg;
                    } else {
                        $from = $num('turn'); $sent = $from;
                        if ($last > $from) foreach (wcq_turns($r['code'], $from, $last) as $e) { $ctx['out'][] = ['t' => 'turn', 'n' => $e[0], 'c' => $e[1]]; $sent = $e[0]; }
                        if ($last > $sent) $ctx['out'][] = ['t' => 'turn', 'n' => $last];
                        if ($num('rev') !== $r['rev']) $ctx['out'][] = ['t' => 'presence', 'slots' => $slots];
                        $chatSince($num('chat'));
                        if ($num('pz') !== $g['pz']) $ctx['out'][] = ['t' => 'paused', 'v' => (bool) $g['pauseAt'], 'by' => $g['pauseBy']];
                        if ($g['desync'] && empty($c0['ds'])) $ctx['out'][] = ['t' => 'desync', 'n' => $g['desync']];
                        if ($g['recorded'] !== null && empty($c0['rec'])) $ctx['out'][] = ['t' => 'recorded', 'winners' => $g['recorded']];
                        if ($num('hv') !== (int) $g['hv']) $ctx['out'][] = $hubMsg;
                    }
                }
                wcq_ctx_close($ctx);
            }
        }
        unset($r);
    }
    $res = ['msgs' => $ctx['out'], 'cur' => $cur];
    if (!empty($b['lobby'])) {
        // elenco delle partite aperte; chi lo guarda fa anche pulizia delle stanze abbandonate
        $list = [];
        foreach (wcq_all_codes() as $c) {
            $x = get_option('webfrontline_room_' . $c); if (!is_array($x)) continue;
            $seen = 0; foreach ($x['slots'] as $s) if ($s['k'] === 'human') $seen = max($seen, (int) $s['seen']);
            if ($now - $seen > ($x['state'] === 'lobby' ? WCQ_LOBBY_OUT_MS + 5000 : ($x['state'] === 'over' ? 600000 : WCQ_EMPTY_MS)) + 5000) { wcq_sweep_room($c, $now); continue; }
            if ($x['state'] === 'lobby' && empty($x['priv'])) $list[] = wcq_room_summary($x);
        }
        $res['msgs'][] = ['t' => 'rooms', 'rooms' => $list];
    }
    // presenza, sfide ricevute e rifiuti: in partita solo ogni 20 secondi, per non pesare sul sito
    $slow = $now - $cur['p'] >= 20000 || $now < $cur['p'];
    if ($slow) { wcq_mark_online($id); $res['cur']['p'] = $now; }
    if ($slow || !$inPlay) {
        $inv = get_transient('webfrontline_inv_' . $id);
        $outInv = [];
        foreach (is_array($inv) ? $inv : [] as $x) {
            if ($now - $x['at'] >= WCQ_INVITE_MS) continue;
            $rr = get_option('webfrontline_room_' . $x['code']);
            if (is_array($rr) && $rr['state'] === 'lobby') $outInv[] = ['code' => $x['code'], 'from' => $x['name'], 'av' => $x['av'], 'room' => $x['room']];
        }
        $res['invites'] = $outInv;
        $dc = get_transient('webfrontline_dc_' . $id);
        if (is_array($dc) && $dc) { delete_transient('webfrontline_dc_' . $id); $res['declined'] = array_map(function ($x) { return ['code' => $x['code'], 'name' => $x['name']]; }, $dc); }
        else $res['declined'] = [];
    }
    if ($slow) {
        $on = 0; $t = time();
        foreach (wcq_online_map() as $k => $at) if ((int) $k !== (int) $id && $t - $at < WCQ_ONLINE_MS / 1000 && !wcq_umeta($k, 'webfrontline_online_hidden')) $on++;
        $res['online'] = $on;
    }
    return $res;
}
function wcq_sweep_room($code, $now) {
    if (!wcq_lock('r' . $code)) return;
    $r = wcq_room_load($code);
    if ($r && wcq_touch_room($r, $now)) { wcq_flush_cmds($r); if (!empty($r['_dirty'])) wcq_room_save($r); }
    wcq_unlock('r' . $code);
}
function wcq_sweep_all() { $now = wcq_ms(); foreach (wcq_all_codes() as $c) wcq_sweep_room($c, $now); }

// risposta completa a POST api/sync (usata sia dal plugin sia da rt.php)
function wcq_sync_request() {
    if ((isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : '') !== 'POST') return wcq_out(405, ['error' => 'Metodo non consentito']);
    if (!wcq_origin_ok()) return wcq_out(403, ['error' => 'Origine non consentita']);
    $id = wcq_session_user();
    if (!$id) return wcq_out(401, ['error' => 'Serve un account: accedi o registrati.']);
    $body = file_get_contents('php://input', false, null, 0, 262145);
    if ($body === false || strlen($body) > 262144) return wcq_out(413, ['error' => 'Richiesta troppo grande']);
    $b = json_decode($body === '' ? '{}' : $body, true);
    if (!is_array($b)) return wcq_out(400, ['error' => 'Richiesta non valida']);
    return wcq_out(200, wcq_sync($id, $b, json_decode($body === '' ? '{}' : $body)));
}
