<?php

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

require __DIR__ . '/PHPMailer/src/Exception.php';
require __DIR__ . '/PHPMailer/src/PHPMailer.php';
require __DIR__ . '/PHPMailer/src/SMTP.php';
require_once __DIR__ . '/config/app.php';

// require 'PHPMailer/src/Exception.php';
// require 'PHPMailer/src/PHPMailer.php';
// require 'PHPMailer/src/SMTP.php';

// ---------------------------------------------------
function sendOTP($email,$otp){

    $mail = new PHPMailer(true);

    try{
        $smtpUsername = defined('SMTP_USERNAME') ? SMTP_USERNAME : '';
        $smtpPassword = defined('SMTP_PASSWORD') ? SMTP_PASSWORD : '';

        if($smtpUsername === '' || $smtpPassword === ''){
            error_log('SMTP is not configured. Update config/app.php before sending OTP emails.');
            return false;
        }

        $mail->isSMTP();

        $mail->Host = SMTP_HOST;
        $mail->SMTPAuth = true;
        $mail->Username = $smtpUsername;
        $mail->Password = $smtpPassword;
        $mail->SMTPSecure = SMTP_SECURE;
        $mail->Port = (int) SMTP_PORT;

        // Local XAMPP/Windows PHP installs often don't have a proper CA
        // certificate bundle configured, which makes the TLS handshake to
        // smtp.gmail.com fail with "certificate verify failed" even when
        // the credentials are correct. This relaxes certificate checking,
        // but ONLY when APP_DEBUG is on (i.e. local/dev), never in
        // production (e.g. InfinityFree, where this isn't needed anyway).
        if(defined('APP_DEBUG') && APP_DEBUG){
            $mail->SMTPOptions = [
                'ssl' => [
                    'verify_peer' => false,
                    'verify_peer_name' => false,
                    'allow_self_signed' => true
                ]
            ];
        }

        $fromEmail = defined('SMTP_FROM_EMAIL') && SMTP_FROM_EMAIL !== ''
            ? SMTP_FROM_EMAIL
            : $smtpUsername;

        $mail->setFrom(
            $fromEmail,
            SMTP_FROM_NAME
        );

        $mail->addAddress($email);

        $mail->isHTML(true);

        $mail->Subject =
        "Password Reset OTP";

        $mail->Body = "
            <h2>Password Reset OTP</h2>
            <h1>$otp</h1>
            <p>
            OTP valid for 10 minutes.
            </p>
        ";

        $mail->send();

        return true;

    }catch(Exception $e){

        error_log('OTP mail error: ' . $mail->ErrorInfo);
        $GLOBALS['last_mail_error'] = $mail->ErrorInfo;
        return false;
    }
}
// ---------------------------------------------------

// function sendResetLink($email, $link){

//     $mail = new PHPMailer(true);

//     try {

//         $mail->isSMTP();
//         $mail->Host = 'smtp.gmail.com';
//         $mail->SMTPAuth = true;

//         $mail->Username = 'buynetic.allshop@gmail.com';
//         $mail->Password = 'kbld oyln ytrk gasz';

//         // $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
//         $mail->SMTPSecure = 'tls';
//         $mail->Port = 587;

//         $mail->SMTPOptions = array(
//     'ssl' => array(
//         'verify_peer' => false,
//         'verify_peer_name' => false,
//         'allow_self_signed' => true
//     )
// );

//         $mail->setFrom('buynetic.allshop@gmail.com', 'Password Reset System');
//         $mail->addAddress($email);

//         $mail->isHTML(true);
//         $mail->Subject = "Reset Your Password";

//         $mail->Body = "
//             <h3>Password Reset Request</h3>
//             <p>Click below link to reset your password:</p>
//             <a href='$link'>Reset Password</a>
//             <p>This link will expire in 15 minutes.</p>
//         ";

//         $mail->send();
//         return true;

//     } catch (Exception $e) {
//     echo "MAIL ERROR: " . $mail->ErrorInfo;
//     echo "<br>";
//     echo $e->getMessage();
//     exit;
// }
// }