<?php
/**
 * Plugin Name: MethodePay Checkout Embed
 * Description: Put a MethodePay checkout on any page with a shortcode. Copy yours from Website embed in your MethodePay dashboard.
 * Version: 1.0.0
 * Author: MethodePay
 * License: GPLv2 or later
 * Requires at least: 5.8
 * Requires PHP: 7.4
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * The checkout link, or '' if it is not one of ours. The page also loads a
 * script from this host, so a writer on the site must not be able to pick it.
 */
function methodepay_embed_url($raw) {
    $url = esc_url_raw(trim((string) $raw), array('https', 'http'));
    $parts = wp_parse_url($url);
    if (empty($parts['host']) || empty($parts['path']) || !preg_match('#^/c/[^/]+/[^/]+/?$#', $parts['path'])) {
        return '';
    }
    $host = strtolower($parts['host']) . (isset($parts['port']) ? ':' . $parts['port'] : '');
    // A site owner can point this elsewhere from wp-config.php.
    if (defined('METHODEPAY_CHECKOUT_HOST')) {
        return $host === METHODEPAY_CHECKOUT_HOST ? $url : '';
    }
    $ours = $host === 'methodepay.com' || substr($host, -15) === '.methodepay.com';
    return $ours && $parts['scheme'] === 'https' ? $url : '';
}

/** Black or white, whichever is easier to read on the button. */
function methodepay_embed_ink($color) {
    $light = 0;
    foreach (array(1 => 0.2126, 3 => 0.7152, 5 => 0.0722) as $at => $weight) {
        $v = hexdec(substr($color, $at, 2)) / 255;
        $light += $weight * ($v <= 0.03928 ? $v / 12.92 : pow(($v + 0.055) / 1.055, 2.4));
    }
    return $light > 0.179 ? '#111111' : '#ffffff';
}

/** [methodepay url="https://app.methodepay.com/c/store/product" type="popup" text="Buy now" color="#0f3b33"] */
function methodepay_embed_shortcode($atts) {
    $a = shortcode_atts(array('url' => '', 'type' => 'popup', 'text' => 'Buy now', 'color' => '#0f3b33'), $atts, 'methodepay');
    $url = methodepay_embed_url($a['url']);
    if ($url === '') {
        return current_user_can('edit_posts')
            ? '<p><strong>MethodePay:</strong> this shortcode has no valid checkout link. Copy it again from your MethodePay dashboard. (Visitors do not see this message.)</p>'
            : '';
    }
    $type = in_array($a['type'], array('popup', 'inline', 'link'), true) ? $a['type'] : 'popup';
    $color = preg_match('/^#[0-9a-fA-F]{6}$/', $a['color']) ? $a['color'] : '#0f3b33';
    if ($type !== 'link') {
        $parts = wp_parse_url($url);
        $home = $parts['scheme'] . '://' . $parts['host'] . (isset($parts['port']) ? ':' . $parts['port'] : '');
        wp_enqueue_script('methodepay-embed', $home . '/embed.js', array(), null, true);
    }
    return sprintf(
        '<a href="%s"%s style="display:inline-block;padding:14px 28px;border-radius:10px;background:%s;color:%s;font-weight:600;text-decoration:none">%s</a>',
        esc_url($url),
        $type === 'link' ? '' : ' data-methodepay="' . esc_attr($type) . '"',
        esc_attr($color),
        esc_attr(methodepay_embed_ink($color)),
        esc_html($a['text'])
    );
}
add_shortcode('methodepay', 'methodepay_embed_shortcode');
