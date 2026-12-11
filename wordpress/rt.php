<?php
/* WebFrontline – risposta veloce per le partite online.
 * In partita ogni giocatore chiama api/sync cinque volte al secondo: qui WordPress viene avviato "al minimo"
 * (SHORTINIT: solo database e opzioni, niente tema né altri plugin), così ogni risposta costa pochi millisecondi.
 * Il gioco prova questo indirizzo e, se non risponde (file bloccato dal server, cartelle spostate), usa da solo
 * la strada normale <gioco>/api/sync, che fa le stesse cose. */
define('SHORTINIT', true);
$wcq_dir = __DIR__;
for ($wcq_i = 0; $wcq_i < 6 && !is_file($wcq_dir . '/wp-load.php'); $wcq_i++) $wcq_dir = dirname($wcq_dir);
if (!is_file($wcq_dir . '/wp-load.php')) { http_response_code(404); exit; }
require $wcq_dir . '/wp-load.php';
if (!defined('ABSPATH') || !function_exists('get_metadata')) { http_response_code(404); exit; }
require __DIR__ . '/sync.php';
$wcq_set = get_option('webfrontline_settings');
if (is_array($wcq_set) && isset($wcq_set['fast']) && !$wcq_set['fast']) { http_response_code(404); exit; }
header_remove('X-Powered-By');
wcq_sync_request();
