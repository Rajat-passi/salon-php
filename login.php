<?php

include("config/database.php");
include("jwt/jwt_handler.php");
include("mail_config.php");

session_start();

$message = "";

/* ---------------------------
   STEP 1: LOGIN CHECK
----------------------------*/
if(isset($_POST['login'])){

    $email = $_POST['email'];
    $password = $_POST['password'];

    $query = "SELECT * FROM users WHERE email='$email'";
    $result = mysqli_query($conn, $query);

    if(mysqli_num_rows($result) > 0){

        $user = mysqli_fetch_assoc($result);

        if(password_verify($password, $user['password'])){

            // 🔥 OTP GENERATE
            $otp = rand(100000, 999999);
            $expiry = date("Y-m-d H:i:s", strtotime("+10 minutes"));

            // SAVE OTP IN DB
            mysqli_query($conn, "
                UPDATE users 
                SET otp='$otp', otp_expiry='$expiry'
                WHERE email='$email'
            ");

            // SEND OTP EMAIL
            if(sendOTP($email, $otp)){
                // STORE EMAIL IN SESSION
                $_SESSION['otp_email'] = $email;

                // GO TO OTP STEP (same file)
                header("Location: login.php?step=otp");
                exit();
            }

            $message = "OTP email could not be sent. Please check SMTP settings in config/app.php.";

        } else {
            $message = "Wrong Password";
        }

    } else {
        $message = "User Not Found";
    }
}

/* ---------------------------
   STEP 2: OTP VERIFY
----------------------------*/
if(isset($_POST['verify_otp'])){

    $email = $_SESSION['otp_email'];
    $otp = $_POST['otp'];

    $query = mysqli_query($conn,"
        SELECT * FROM users 
        WHERE email='$email' 
        AND otp='$otp'
    ");

    if(mysqli_num_rows($query) > 0){

        $user = mysqli_fetch_assoc($query);

        if(strtotime($user['otp_expiry']) > time()){

            // CLEAR OTP
            mysqli_query($conn,"
                UPDATE users 
                SET otp=NULL, otp_expiry=NULL
                WHERE email='$email'
            ");

            // CREATE JWT
            // ==========================
// ACCESS TOKEN (1 Hour)
// ==========================

$accessPayload = [
    "user_id"   => $user['id'],
    "username"  => $user['username'],
    "email"     => $user['email'],
    "role"      => $user['role'],
    "salon_id"  => $user['salon_id'],
    "type"      => "access",
    "exp"       => time() + (60 * 60)
];


// ==========================
// REFRESH TOKEN (30 Days)
// ==========================

$refreshPayload = [
    "user_id"   => $user['id'],
    "type"      => "refresh",
    "exp"       => time() + (60 * 60 * 24 * 30)
];


$jwtHandler = new JWTHandler();

$accessToken = $jwtHandler->generateAccessToken([
    "user_id"   => $user['id'],
    "username"  => $user['username'],
    "email"     => $user['email'],
    "role"      => $user['role'],
    "salon_id"  => $user['salon_id']
]);

$refreshToken = $jwtHandler->generateRefreshToken($user['id']);

            // ACCESS TOKEN (Optional Cookie)




// REFRESH TOKEN (MOST IMPORTANT)

$isHttps = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';

setcookie(
    "refresh_token",
    $refreshToken,
    [
        "expires"  => time() + (60 * 60 * 24 * 30),
        "path"     => "/",
        "secure"   => $isHttps,
        "httponly" => true,
        "samesite" => "Lax"
    ]
);


unset($_SESSION['otp_email']);

?>


<script>

sessionStorage.setItem(
    "access_token",
    "<?php echo $accessToken; ?>"
);

localStorage.setItem(
    "role",
    "<?php echo $user['role']; ?>"
);

localStorage.setItem(
    "username",
    "<?php echo $user['username']; ?>"
);

window.location.replace("html/index.html");

</script>


<?php

exit();
            // ------------------------------------------

            exit();

        } else {
            $message = "OTP Expired";
        }

    } else {
        $message = "Invalid OTP";
    }
}


// include("config/database.php");
// include("jwt/jwt_handler.php");

// // include("config.php");
// // include("jwt_helper.php");

// $message = "";

// if(isset($_POST['login'])){

//     $email = $_POST['email'];
//     $password = $_POST['password'];
//      $selectedRole = $_POST['role']; // user selected role (LOGIN TIME)

//     $query = "SELECT * FROM users WHERE email='$email'";

//     $result = mysqli_query($conn, $query);

//     if(mysqli_num_rows($result) > 0){

//         $user = mysqli_fetch_assoc($result);

//         if(password_verify($password, $user['password'])){

//          // 🔥 ROLE CHECK (IMPORTANT)
//             if($user['role'] != $selectedRole){
//                 $message = "Role mismatch!";
//             }
//             else {

        

//             $payload = [
//                 "id" => $user['id'],
//                 "username" => $user['username'],
//                 "email" => $user['email'],
//                 "role" => $user['role'],
//                 "salon_id" => $user['salon_id'],
//                 "exp" => time() + (60 * 60)
//             ];

//             // -------------------------------
//             $jwtHandler = new JWTHandler();
//             $jwt = $jwtHandler->generateToken($payload);
//             // -------------------------------

//             // $jwt = generateJWT($payload);

//             setcookie("token", $jwt, time() + 3600, "/");

//             header("Location: test.html");
//             exit();

//         } else {
//             $message = "Wrong Password";
//         }

//     } else {
//         $message = "User Not Found";
//     }
// }

?>

<!DOCTYPE html>
<html>
<head>
    <title>Login with OTP</title>
    <link rel="stylesheet" href="style.css">
</head>
<body>

<div class="container">

    <h2>Login System</h2>

    <p style="color:red;"><?php echo $message; ?></p>

    <!-- ================= LOGIN FORM ================= -->
    <?php if(!isset($_GET['step'])){ ?>

        <form method="POST">

            <input type="email" name="email" placeholder="Email" required>

            <input type="password" name="password" placeholder="Password" required>

            <button type="submit" name="login">Login</button>

        </form>

    <?php } ?>


    <!-- ================= OTP FORM ================= -->
    <?php if(isset($_GET['step']) && $_GET['step'] == "otp"){ ?>

        <h3>Enter OTP sent to your email</h3>

        <form method="POST">

            <input type="text" name="otp" placeholder="Enter OTP" required>

            <button type="submit" name="verify_otp">Verify OTP</button>

        </form>

    <?php } ?>

    <div style="margin-top:10px;">
        <a href="register.php">Create Account</a>
        &nbsp; | &nbsp;
        <a href="forgot_password.php">Forgot Password?</a>
    </div>

</div>

</body>
</html>