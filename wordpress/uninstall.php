<?php
/* WebFrontline – disinstallazione: toglie la tabella dei turni, le stanze, le impostazioni e il ruolo dei giocatori.
 * Gli account dei giocatori restano tra gli utenti di WordPress (senza ruolo): si eliminano da Utenti, se si vuole. */
if (!defined('WP_UNINSTALL_PLUGIN')) exit;
global $wpdb;
$wpdb->query('DROP TABLE IF EXISTS ' . $wpdb->prefix . 'webfrontline_turns');
$wpdb->query("DELETE FROM {$wpdb->options} WHERE option_name LIKE 'webfrontline\\_%' OR option_name LIKE '\\_transient\\_webfrontline\\_%' OR option_name LIKE '\\_transient\\_timeout\\_webfrontline\\_%'");
$wpdb->query("DELETE FROM {$wpdb->usermeta} WHERE meta_key LIKE 'webfrontline\\_%'");
remove_role('webfrontline_player');
wp_clear_scheduled_hook('webfrontline_sweep');
