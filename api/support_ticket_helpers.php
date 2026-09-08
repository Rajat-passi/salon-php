<?php

function supportTicketCode($id){
    return "TKT-" . str_pad((int)$id, 5, "0", STR_PAD_LEFT);
}

// Mirrors the React app's allowed status transitions, so a ticket can't
// jump straight from OPEN to CLOSED, etc.
function supportTicketTransitions(){
    return [
        "OPEN" => ["IN_PROGRESS", "WAITING_FOR_USER", "REJECTED"],
        "IN_PROGRESS" => ["WAITING_FOR_USER", "RESOLVED", "REJECTED"],
        "WAITING_FOR_USER" => ["IN_PROGRESS"],
        "RESOLVED" => ["CLOSED"],
        "CLOSED" => [],
        "REJECTED" => []
    ];
}

?>
