<?php

// error_reporting(E_ALL);
// ini_set('display_errors', 1);

// include("mail_config.php");
// include("config.php");

// $message = "";

// if(isset($_POST['send_link'])){

//     $email = trim(strtolower($_POST['email']));

//     $check = mysqli_query($conn, "SELECT * FROM users WHERE email='$email'");

//     if(mysqli_num_rows($check) > 0){

//         // 🔥 generate secure token
//         $token = bin2hex(random_bytes(50));

//         // expiry (15 minutes)
//         $expires = date("Y-m-d H:i:s", time() + 900);

//         // delete old tokens
//         mysqli_query($conn, "DELETE FROM password_resets WHERE email='$email'");

//         // insert new token
//         mysqli_query($conn, "INSERT INTO password_resets(email, token, expires_at)
//                              VALUES('$email','$token','$expires')");

//         // 🔥 reset link
//         $resetLink = "http://localhost/jwt_login_system/reset_password.php?token=$token";

//         // send email
//         sendResetLink($email, $resetLink);

//         header("Location: link_sent.php");
//         exit();

//     } else {
//         $message = "Email not found";
//     }
// }

// --------------------------------------------------------------------------------

error_reporting(E_ALL);
ini_set('display_errors', 1);

include("config/database.php");
include("mail_config.php");

$message = "";

if(isset($_POST['send_otp'])){

    // 🔥 clean email
    $email = trim(strtolower($_POST['email']));

    // check user exists
    $check = mysqli_query(
$conn,
"
SELECT id,email 
FROM users
WHERE LOWER(email)=LOWER('$email')
"
);
    // $check = mysqli_query($conn, "
    //     SELECT * FROM users WHERE email='$email'
    // ");

    if(mysqli_num_rows($check) > 0){

        // 🔥 generate OTP
        $otp = rand(100000, 999999);
        $expiry = date("Y-m-d H:i:s", strtotime("+10 minutes"));

        // 🔥 delete old OTP
        mysqli_query(
$conn,
"
DELETE FROM password_resets
WHERE LOWER(email)=LOWER('$email')
"
);
        // mysqli_query($conn, "
        //     DELETE FROM password_resets WHERE email='$email'
        // ");

        // 🔥 insert OTP in DB
        $sql = "
INSERT INTO password_resets
(
email,
otp,
token,
expires_at,
created_at
)
VALUES
(
'$email',
'$otp',
NULL,
'$expiry',
NOW()
)
";


$insert = mysqli_query($conn,$sql);


if(!$insert){

    die(
        "INSERT FAILED : "
        . mysqli_error($conn)
    );

}


if(!$insert){

    die(
        "INSERT ERROR: " . mysqli_error($conn)
    );

}
        // $insert = mysqli_query($conn, "
        //     INSERT INTO password_resets (email, otp, token, expires_at)
        //     VALUES ('$email', '$otp', NULL, '$expiry')
        // ");

        if(!$insert){
            die("DB ERROR: " . mysqli_error($conn));
        }

        // 🔥 send email safely
        $sent = false;

        if(function_exists('sendOTP')){

            $sent = sendOTP($email, $otp);

        } else {
            die("MAIL FUNCTION sendOTP NOT FOUND");
        }

        // 🔥 check email status
        if(!$sent){
            $message = "EMAIL NOT SENT - check SMTP settings in config/app.php";
        } else {
            header("Location: verify_otp.php?email=" . urlencode($email));
            exit();
        }

        // 🔥 success redirect
    } else {
        $message = "Email Not Found";
    }
}

?>

<!DOCTYPE html>
<html>
<head>
    <title>Forgot Password</title>
</head>
<body>

<h2>Forgot Password (OTP)</h2>

<form method="POST">

    <input type="email" name="email" placeholder="Enter Email" required>

    <button type="submit" name="send_otp">
        Send OTP
    </button>

</form>

<p style="color:red;"><?php echo $message; ?></p>

</body>
</html>
