<?php

function sendCorsHeaders($methods = 'POST', $headers = 'Content-Type, Authorization'){
    if(headers_sent()){
        return;
    }

    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';

    if($origin !== ''){
        $originHost = parse_url($origin, PHP_URL_HOST);
        $currentHost = $_SERVER['HTTP_HOST'] ?? '';
        $currentHost = preg_replace('/:\d+$/', '', $currentHost);

        if($originHost && strcasecmp($originHost, $currentHost) === 0){
            header('Access-Control-Allow-Origin: ' . $origin);
        }
    }

    header('Vary: Origin');
    header('Access-Control-Allow-Credentials: true');
    header('Access-Control-Allow-Methods: ' . $methods);
    header('Access-Control-Allow-Headers: ' . $headers);
}

