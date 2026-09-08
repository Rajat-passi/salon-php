<?php

require_once __DIR__ . "/../../../config/database.php";
require_once __DIR__ . "/../../../config/account_registration.php";
require_once __DIR__ . "/../../../jwt/jwt_handler.php";
require_once __DIR__ . "/../../../middleware/refresh_session_store.php";
require_once __DIR__ . "/../../../mail_config.php";

session_start();

$message = "";
$scriptName = str_replace("\\", "/", $_SERVER["SCRIPT_NAME"] ?? "");

if(preg_match("#^(.*)/html/pages/auths/auth-login-v3\.php$#", $scriptName, $matches)){
    $appBasePath = $matches[1];
} elseif(preg_match("#^(.*)/html/pages/auths/auth-login\.php$#", $scriptName, $matches)){
    $appBasePath = $matches[1];
} elseif(preg_match("#^(.*)/auth-login-v3\.php$#", $scriptName, $matches)){
    $appBasePath = $matches[1];
} elseif(preg_match("#^(.*)/auth-login\.php$#", $scriptName, $matches)){
    $appBasePath = $matches[1];
} else {
    $appBasePath = "";
}

if($appBasePath === "/" || $appBasePath === "."){
    $appBasePath = "";
}

$appBaseUrl = $appBasePath === "" ? "/" : $appBasePath . "/";
$loginUrl = $scriptName;
$loginPageUrl = $loginUrl;
$registerUrl = $loginUrl . "?view=register";
$forgotUrl = $loginUrl . "?view=forgot";
$forgotOtpUrl = $loginUrl . "?view=forgot_otp";
$resetUrl = $loginUrl . "?view=reset";
// -----------------
$dashboardUrl = $appBaseUrl . "html/index.html";
$branchSelectUrl = $appBaseUrl . "branch_select.html";
// -----------------
// $dashboardUrl = $appBaseUrl . "test.html";
$isOtpStep = isset($_GET["step"]) && $_GET["step"] === "otp";
$authView = $_GET["view"] ?? "login";
$messageType = "danger";

if($isOtpStep){
    $authView = "login_otp";
}

if(!in_array($authView, ["login", "login_otp", "register", "forgot", "forgot_otp", "reset"], true)){
    $authView = "login";
}

if(isset($_POST["login"])){
    $authView = "login";
    $email = trim($_POST["email"] ?? "");
    $password = $_POST["password"] ?? "";
    $loginValue = mysqli_real_escape_string($conn, $email);

    $result = mysqli_query($conn, "
        SELECT * FROM users
        WHERE email='$loginValue'
        OR BINARY username='$loginValue'
        LIMIT 1
    ");

    if($result && mysqli_num_rows($result) > 0){
        $user = mysqli_fetch_assoc($result);

        if(password_verify($password, $user["password"]) || md5($password) === $user["password"]){
            $otp = random_int(100000, 999999);
            $expiry = date("Y-m-d H:i:s", strtotime("+10 minutes"));
            $userEmail = mysqli_real_escape_string($conn, $user["email"]);

            mysqli_query($conn, "
                UPDATE users
                SET otp='$otp', otp_expiry='$expiry'
                WHERE email='$userEmail'
            ");

            if(sendOTP($user["email"], $otp)){
                $_SESSION["otp_email"] = $user["email"];

                header("Location: " . $loginUrl . "?step=otp");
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

if(isset($_POST["register"])){
    $authView = "register";
    $username = trim($_POST["username"] ?? "");
    $email = trim(strtolower($_POST["register_email"] ?? ""));
    $password = $_POST["register_password"] ?? "";
    $confirmPassword = $_POST["confirm_password"] ?? "";

    if($username === "" || $email === "" || $password === ""){
        $message = "All fields are required";
    } elseif(!filter_var($email, FILTER_VALIDATE_EMAIL)){
        $message = "Please enter a valid email";
    } elseif(strlen($password) < 6){
        $message = "Password must be at least 6 characters";
    } elseif($password !== $confirmPassword){
        $message = "Password and confirm password do not match";
    } else {
        $usernameEsc = mysqli_real_escape_string($conn, $username);
        $emailEsc = mysqli_real_escape_string($conn, $email);

        $check = mysqli_query($conn, "
            SELECT id FROM users
            WHERE email='$emailEsc'
            OR username='$usernameEsc'
            LIMIT 1
        ");

        if($check && mysqli_num_rows($check) > 0){
            $message = "Email or Username Already Exists";
        } else {
            $hashedPassword = password_hash($password, PASSWORD_DEFAULT);
            $hashedPasswordEsc = mysqli_real_escape_string($conn, $hashedPassword);

            // Every standalone account gets its own salon. The salons.id
            // auto-increment value becomes the user's salon_id, so the new
            // account is never created with salon_id = NULL.
            mysqli_begin_transaction($conn);

            $salonId = createSalonForAccount($conn, $username);

            if($salonId === false){
                mysqli_rollback($conn);
                $message = "Could not create salon for this account";
            } else {
                $insert = mysqli_query($conn, "
                    INSERT INTO users (username, email, password, role, salon_id)
                    VALUES ('$usernameEsc', '$emailEsc', '$hashedPasswordEsc', 'admin', $salonId)
                ");

                if($insert){
                    mysqli_commit($conn);
                    $message = "Registration Successful. Please sign in.";
                    $messageType = "success";
                    $authView = "login";
                    $_POST["email"] = $email;
                } else {
                    mysqli_rollback($conn);
                    $message = "Could not create account";
                }
            }
        }
    }
}

if(isset($_POST["send_reset_otp"])){
    $authView = "forgot";
    $email = trim(strtolower($_POST["reset_email"] ?? ""));

    if(!filter_var($email, FILTER_VALIDATE_EMAIL)){
        $message = "Please enter a valid email";
    } else {
        $emailEsc = mysqli_real_escape_string($conn, $email);
        $check = mysqli_query($conn, "
            SELECT id, email FROM users
            WHERE LOWER(email)=LOWER('$emailEsc')
            LIMIT 1
        ");

        if($check && mysqli_num_rows($check) > 0){
            $user = mysqli_fetch_assoc($check);
            $resetEmail = $user["email"];
            $resetEmailEsc = mysqli_real_escape_string($conn, $resetEmail);
            $otp = random_int(100000, 999999);
            $expiry = date("Y-m-d H:i:s", strtotime("+10 minutes"));

            mysqli_query($conn, "
                DELETE FROM password_resets
                WHERE LOWER(email)=LOWER('$resetEmailEsc')
            ");

            $insert = mysqli_query($conn, "
                INSERT INTO password_resets (email, otp, token, expires_at, created_at)
                VALUES ('$resetEmailEsc', '$otp', NULL, '$expiry', NOW())
            ");

            if(!$insert){
                $insert = mysqli_query($conn, "
                    INSERT INTO password_resets (email, otp, token, expires_at)
                    VALUES ('$resetEmailEsc', '$otp', NULL, '$expiry')
                ");
            }

            if($insert){
                if(sendOTP($resetEmail, $otp)){
                    $_SESSION["reset_email"] = $resetEmail;
                    unset($_SESSION["reset_verified_email"]);

                    header("Location: " . $forgotOtpUrl);
                    exit();
                }

                $message = "Reset OTP email could not be sent. Please check SMTP settings in config/app.php.";
            } else {
                $message = "Reset OTP could not be created";
            }
        } else {
            $message = "Email Not Found";
        }
    }
}

if(isset($_POST["verify_reset_otp"])){
    $authView = "forgot_otp";
    $email = $_SESSION["reset_email"] ?? "";
    $otp = trim($_POST["reset_otp"] ?? "");

    if($email === ""){
        $message = "Please send OTP again";
        $authView = "forgot";
    } elseif($otp === ""){
        $message = "Please enter OTP";
    } else {
        $emailEsc = mysqli_real_escape_string($conn, $email);
        $otpEsc = mysqli_real_escape_string($conn, $otp);

        $query = mysqli_query($conn, "
            SELECT * FROM password_resets
            WHERE LOWER(email)=LOWER('$emailEsc')
            AND otp='$otpEsc'
            LIMIT 1
        ");

        if($query && mysqli_num_rows($query) > 0){
            $row = mysqli_fetch_assoc($query);

            if(strtotime($row["expires_at"]) > time()){
                $_SESSION["reset_verified_email"] = $email;

                header("Location: " . $resetUrl);
                exit();
            } else {
                $message = "OTP Expired";
            }
        } else {
            $message = "Invalid OTP";
        }
    }
}

if(isset($_POST["reset_password"])){
    $authView = "reset";
    $email = $_SESSION["reset_verified_email"] ?? "";
    $password = $_POST["new_password"] ?? "";
    $confirmPassword = $_POST["confirm_new_password"] ?? "";

    if($email === ""){
        $message = "Please verify OTP again";
        $authView = "forgot";
    } elseif(strlen($password) < 6){
        $message = "Password must be at least 6 characters";
    } elseif($password !== $confirmPassword){
        $message = "Password and confirm password do not match";
    } else {
        $emailEsc = mysqli_real_escape_string($conn, $email);
        $hashedPassword = password_hash($password, PASSWORD_DEFAULT);
        $hashedPasswordEsc = mysqli_real_escape_string($conn, $hashedPassword);

        $updated = mysqli_query($conn, "
            UPDATE users
            SET password='$hashedPasswordEsc'
            WHERE email='$emailEsc'
        ");

        if($updated){
            mysqli_query($conn, "
                DELETE FROM password_resets
                WHERE LOWER(email)=LOWER('$emailEsc')
            ");

            unset($_SESSION["reset_email"], $_SESSION["reset_verified_email"]);
            $message = "Password Updated Successfully. Please sign in.";
            $messageType = "success";
            $authView = "login";
        } else {
            $message = "Password could not be updated";
        }
    }
}

if(isset($_POST["verify_otp"])){
    $authView = "login_otp";
    $email = mysqli_real_escape_string($conn, $_SESSION["otp_email"] ?? "");
    $otp = mysqli_real_escape_string($conn, trim($_POST["otp"] ?? ""));

    $query = mysqli_query($conn, "
        SELECT * FROM users
        WHERE email='$email'
        AND otp='$otp'
        LIMIT 1
    ");

    if($query && mysqli_num_rows($query) > 0){
        $user = mysqli_fetch_assoc($query);

        if(strtotime($user["otp_expiry"]) > time()){
            mysqli_query($conn, "
                UPDATE users
                SET otp=NULL, otp_expiry=NULL
                WHERE email='$email'
            ");

            $payload = [
                "user_id" => $user["id"],
                "username" => $user["username"],
                "email" => $user["email"],
                "role" => $user["role"],
                // Super admin is global: do not bind the JWT to the salon_id
                // stored on the users row. The selected salon/branch is
                // established only after the branch-selection step.
                "salon_id" => (($user["role"] ?? "") === "super_admin") ? null : $user["salon_id"]
            ];

            $jwtHandler = new JWTHandler();
            $tokenPair = $jwtHandler->generateTokenPair($payload);

            $accessToken = $tokenPair['access_token'];
            $refreshToken = $tokenPair['refresh_token'];
            $accessTokenExpiry = $tokenPair['access_token_expiry'];
            $refreshTokenExpiry = $tokenPair['refresh_token_expiry'];

            rememberRefreshSession($conn, $user["id"], $refreshToken);

            $isHttps = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';

            // access_token cookie is unused by the API (auth is via the
            // Authorization header + localStorage) but kept for backward
            // compatibility with any code still reading it.
            setcookie("access_token", $accessToken, $accessTokenExpiry, "/");

            // refresh_token MUST match the attributes refresh-token.php sets
            // when it rotates this cookie, or browsers may silently drop it
            // (e.g. samesite mismatches), breaking the silent-refresh flow
            // and forcing a re-login mid-session.
            setcookie("refresh_token", $refreshToken, [
                "expires"  => $refreshTokenExpiry,
                "path"     => "/",
                "secure"   => $isHttps,
                "httponly" => true,
                "samesite" => "Lax"
            ]);
            
            unset($_SESSION["otp_email"]);
            ?>
            <script>
                try {
                    // NOTE: token-manager.js is NOT loaded on this bare OTP-response page
                    // (it's only included on the full dashboard/login page), so the global
                    // `tokenManager` object does not exist here. Calling tokenManager.setTokens()
                    // used to throw a ReferenceError and silently stop this whole script,
                    // which is why the redirect below never used to run.
                    // We write the same keys/format that TokenManager itself would write,
                    // so the dashboard page's tokenManager picks them up correctly on load.
                    // Access Token only
localStorage.setItem(
    "access_token",
    <?php echo json_encode($accessToken); ?>
);

localStorage.setItem(
    "access_token_expiry",
    <?php echo json_encode($accessTokenExpiry * 1000); ?>
);

                    // Set user data in localStorage
                    localStorage.setItem("role", <?php echo json_encode($user["role"]); ?>);
                    localStorage.setItem("username", <?php echo json_encode($user["username"]); ?>);
                    localStorage.setItem("email", <?php echo json_encode($user["email"]); ?>);
                    // Super admin is intentionally not tied to the salon_id
                    // stored in users (even if an old row still contains 1).
                    // Clear any stale salon selection before opening the
                    // global branch-selection screen.
                    if (<?php echo json_encode(($user["role"] ?? "") !== "super_admin" && !empty($user["salon_id"])); ?>) {
                        localStorage.setItem("salon_id", <?php echo json_encode($user["salon_id"]); ?>);
                        localStorage.setItem("selected_salon", <?php echo json_encode($user["salon_id"]); ?>);
                    } else {
                        localStorage.removeItem("salon_id");
                        localStorage.removeItem("selected_salon");
                    }

                    // A fresh login always starts from a clean scope. In
                    // particular, a previous Super Admin branch selection
                    // must never survive into the next login and make the
                    // branch_select screen open in the old branch.
                    localStorage.removeItem("branch_id");
                    localStorage.removeItem("selected_branch");
                    localStorage.removeItem("selected_branch_name");
                    localStorage.removeItem("branch_scope");
                } catch (e) {
                    console.error("Token storage failed:", e);
                }

                // Redirect by role after successful OTP verification:
                // - super_admin/admin: choose a branch first.
                // - staff: never open the branch-selection page; go directly
                //   to the dashboard. Branch add/edit remains restricted to
                //   admin/super_admin on both UI and backend.
                const loggedInRole = <?php echo json_encode(strtolower(trim($user["role"] ?? ""))); ?>;
                const nextUrl = (loggedInRole === "super_admin" || loggedInRole === "admin")
                    ? <?php echo json_encode($branchSelectUrl); ?>
                    : <?php echo json_encode($dashboardUrl); ?>;

                window.location.href = nextUrl;
            </script>
            <?php
            exit();
        } else {
            $message = "OTP Expired";
        }
    } else {
        $message = "Invalid OTP";
    }
}

if($authView === "login_otp" && empty($_SESSION["otp_email"])){
    $authView = "login";
    if($message === ""){
        $message = "Please sign in first to receive OTP";
    }
}

if($authView === "forgot_otp" && empty($_SESSION["reset_email"])){
    $authView = "forgot";
    if($message === ""){
        $message = "Please enter your email to receive OTP";
    }
}

if($authView === "reset" && empty($_SESSION["reset_verified_email"])){
    $authView = "forgot";
    if($message === ""){
        $message = "Please verify OTP before resetting password";
    }
}

$authTitle = [
    "login" => "Sign-In",
    "login_otp" => "Verify Login OTP",
    "register" => "Create Account",
    "forgot" => "Forgot Password",
    "forgot_otp" => "Verify Reset OTP",
    "reset" => "Reset Password"
][$authView];

$authDescription = [
    "login" => "Access the MIRI panel using your email and passcode.",
    "login_otp" => "Enter the verification code sent to your email.",
    "register" => "Create your MIRI panel account.",
    "forgot" => "Enter your account email to receive a reset OTP.",
    "forgot_otp" => "Enter the reset OTP sent to your email.",
    "reset" => "Choose a new password for your account."
][$authView];

?>
<!DOCTYPE html>
<html lang="en" class="js">
<head>
    <base href="<?php echo htmlspecialchars($appBaseUrl, ENT_QUOTES, "UTF-8"); ?>">
    <meta charset="utf-8">
    <meta name="author" content="MIRISOFT SOLUTIONS">
    <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no">
    <meta name="description" content="MIRI secure sign in">
    <link rel="shortcut icon" href="./images/favicon.png">
    <title>Login | MIRISOFT SOLUTIONS</title>
    <link rel="stylesheet" href="./assets/css/dashlite.css?ver=3.2.3">
    <link id="skin-default" rel="stylesheet" href="./assets/css/theme.css?ver=3.2.3">
    <link rel="stylesheet" href="./assets/css/mobile-responsive.css?v=3">
    <style>
        :root{
            --miri-navy:#082d56;
            --miri-navy-deep:#06284d;
            --miri-blue:#1688e8;
            --miri-text:#0b315b;
            --miri-muted:#66788f;
            --miri-border:#d9e0e8;
            --miri-left:#f7f9fc;
        }
        *{box-sizing:border-box;}
        html,body{margin:0!important;padding:0!important;width:100%;height:100%;min-height:0!important;}
        body.miri-auth-page{font-family:Arial,Helvetica,sans-serif!important;background:#fff!important;color:var(--miri-text)!important;overflow:hidden!important;}
        .miri-auth-shell{height:100vh;min-height:0;width:100%;display:flex;overflow:hidden;background:var(--miri-left);}
        .miri-auth-left{position:relative;width:51.2%;height:100vh;min-height:0;box-sizing:border-box;padding:48px 7.2% 28px 5.45%;display:flex;flex-direction:column;overflow:hidden;background:
            radial-gradient(circle at 92% 39%,rgba(30,143,236,.08) 0 1px,transparent 2px),
            linear-gradient(135deg,#fbfcfe 0%,#f5f7fb 100%);}
        .miri-auth-left:before,.miri-auth-left:after{content:"";position:absolute;border:1px solid rgba(37,125,205,.18);border-radius:50%;pointer-events:none;}
        .miri-auth-left:before{width:260px;height:260px;right:-132px;top:180px;box-shadow:0 0 0 22px rgba(37,125,205,.025),0 0 0 45px rgba(37,125,205,.02);}
        .miri-auth-left:after{width:240px;height:240px;right:-120px;bottom:-105px;box-shadow:0 0 0 22px rgba(37,125,205,.025),0 0 0 45px rgba(37,125,205,.02);}
        .miri-dots{position:absolute;width:68px;height:68px;opacity:.42;background-image:radial-gradient(circle,#a9c7e7 2px,transparent 2.5px);background-size:18px 18px;pointer-events:none;}
        .miri-dots-top{right:55px;top:50px}.miri-dots-bottom{right:172px;bottom:12px}
        .miri-auth-main{position:relative;z-index:2;width:100%;max-width:500px;height:100%;min-height:0;margin:0 auto;display:flex;flex-direction:column;}
        .miri-brand{display:block;align-self:center;text-decoration:none;width:max-content;margin-bottom:62px;flex:0 0 auto;}
        .miri-brand img{display:block;width:128px;height:61px;object-fit:contain;object-position:left center;}
        .miri-head{flex:0 0 auto;}
        .miri-head h1{font-size:40px;line-height:1.08;margin:0 0 12px;font-weight:700;letter-spacing:-.8px;color:#0b315b;}
        .miri-head p{font-size:17px;line-height:1.45;margin:0 0 22px;color:#64768d;max-width:430px;}
        .miri-alert{border-radius:8px;padding:9px 12px;margin:0 0 13px;font-size:13px;border:1px solid rgba(210,60,60,.18);background:#fff4f4;color:#b42318;}
        .miri-alert.success{border-color:rgba(25,135,84,.18);background:#effaf4;color:#18794e;}
        .miri-form{width:100%;}
        .miri-form-group{margin:0 0 16px;}
        .miri-label-row{display:flex;justify-content:space-between;align-items:center;margin-bottom:7px;}
        .miri-label{font-size:14px;font-weight:700;color:#17314d;}
        .miri-link{color:#1978c9;text-decoration:none;font-weight:600;font-size:14px;}
        .miri-link:hover{text-decoration:underline;}
        .miri-input-wrap{position:relative;}
        .miri-input-icon{position:absolute;left:16px;top:50%;width:19px;height:19px;transform:translateY(-50%);color:#73869c;display:flex;align-items:center;justify-content:center;z-index:2;}
        .miri-input-icon svg{width:18px;height:18px;display:block;}
        .miri-input{width:100%;height:52px!important;box-sizing:border-box;border:1px solid var(--miri-border)!important;border-radius:9px!important;background:#fff!important;box-shadow:0 2px 7px rgba(20,48,77,.025)!important;padding:0 46px!important;font-size:15px!important;color:#233d58!important;outline:none!important;transition:border-color .15s,box-shadow .15s;}
        .miri-input::placeholder{color:#8091a5;opacity:1;}
        .miri-input:focus{border-color:#7bb5e8!important;box-shadow:0 0 0 3px rgba(22,136,232,.09)!important;}
        .miri-eye{position:absolute;right:13px;top:50%;transform:translateY(-50%);border:0;background:transparent;color:#74869a;cursor:pointer;padding:6px;z-index:3;}
        .miri-eye svg{width:18px;height:18px;display:block;}
        .miri-submit{width:100%;height:52px;border:0;border-radius:8px;background:linear-gradient(90deg,#082d56,#07325f)!important;color:#fff!important;font-size:17px;font-weight:700;cursor:pointer;box-shadow:0 5px 12px rgba(6,40,77,.12);transition:transform .12s,box-shadow .12s,background .12s;}
        .miri-submit:hover{background:linear-gradient(90deg,#06284d,#0a396b)!important;box-shadow:0 7px 16px rgba(6,40,77,.17);transform:translateY(-1px);}
        .miri-note{text-align:left;margin-top:21px;font-size:15px;color:#708196;}
        .miri-note a{color:#1978c9;text-decoration:none;font-weight:600;}
        .miri-footer{position:relative;z-index:2;margin-top:auto;padding-top:20px;color:#718297;flex:0 0 auto;}
        .miri-footer-links{display:flex;align-items:center;gap:26px;flex-wrap:wrap;}
        .miri-footer-links a,.miri-footer-language{font-size:13px;color:#237bbf;text-decoration:none;}
        .miri-footer-language{display:inline-flex;align-items:center;gap:7px;cursor:pointer;}
        .miri-footer-language:after{content:"";width:6px;height:6px;border-right:1px solid #237bbf;border-bottom:1px solid #237bbf;transform:rotate(45deg) translateY(-2px);}
        .miri-copyright{font-size:13px;margin-top:14px;color:#8090a2;}
        .miri-auth-right{position:relative;width:48.8%;height:100vh;min-height:0;background:#072b54;display:flex;align-items:center;justify-content:center;overflow:hidden;}
        .miri-right-visual{position:absolute;inset:-10px 0;background:url('./assets/images/miri-login-right-hq.jpg') center center/100% 100% no-repeat;will-change:transform;animation:miriRightFloat 5.5s ease-in-out infinite;transform:translate3d(0,0,0);z-index:1;}
        /* Subtle card-only hover shine: no image swap, no scale, no harsh glow. */
        .miri-card-shine{position:absolute;z-index:4;width:min(74%,560px);height:calc(100% - 80px);left:50%;top:50%;transform:translate(-50%,-50%);border-radius:28px;overflow:hidden;pointer-events:none;opacity:0;background:linear-gradient(108deg,transparent 35%,rgba(255,255,255,.035) 43%,rgba(255,255,255,.12) 50%,rgba(255,255,255,.035) 57%,transparent 65%);background-size:220% 100%;background-position:-120% 0;transition:opacity .25s ease;}
        .miri-card-shine:after{content:"";position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 1px rgba(255,255,255,.045);pointer-events:none;}
        .miri-auth-right:hover .miri-card-shine{opacity:1;animation:miriCardShine 2.1s ease-in-out infinite;}
        .miri-auth-right:before{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(4,35,69,.02),rgba(2,28,57,.06));pointer-events:none;z-index:2;}
        .miri-auth-right:after{content:"";position:absolute;width:430px;height:430px;right:-170px;top:-165px;border:1px solid rgba(255,255,255,.07);border-radius:50%;box-shadow:0 0 0 28px rgba(255,255,255,.025),0 0 0 58px rgba(255,255,255,.018);pointer-events:none;z-index:3;}
        @keyframes miriCardShine{
            0%,20%{background-position:-120% 0;}
            75%,100%{background-position:120% 0;}
        }
        @keyframes miriRightFloat{
            0%,100%{transform:translate3d(0,-7px,0);}
            50%{transform:translate3d(0,7px,0);}
        }
        @media (prefers-reduced-motion:reduce){
            .miri-right-visual{animation:none;transform:none;}
        }
        .miri-custom-footer-hide{display:none!important;}
        /* Compact registration view: keep the complete form and the "Sign in instead" link visible on a standard desktop viewport. */
        body.miri-auth-view-register .miri-auth-left{padding-top:34px;padding-bottom:20px;}
        body.miri-auth-view-register .miri-brand{margin-bottom:34px;}
        body.miri-auth-view-register .miri-brand img{width:122px;height:58px;}
        body.miri-auth-view-register .miri-head h1{font-size:34px;line-height:1.06;margin-bottom:8px;letter-spacing:-.55px;}
        body.miri-auth-view-register .miri-head p{font-size:15px;line-height:1.35;margin-bottom:16px;}
        body.miri-auth-view-register .miri-form-group{margin-bottom:10px;}
        body.miri-auth-view-register .miri-label-row{margin-bottom:5px;}
        body.miri-auth-view-register .miri-label{font-size:13px;}
        body.miri-auth-view-register .miri-input{height:46px!important;font-size:14px!important;}
        body.miri-auth-view-register .miri-submit{height:48px;font-size:16px;}
        body.miri-auth-view-register .miri-note{margin-top:12px;font-size:14px;}
        body.miri-auth-view-register .miri-footer{padding-top:8px;}
        @media (max-width:1100px){
            .miri-auth-left{padding-left:6%;padding-right:6%;}
            .miri-brand{margin-bottom:50px}.miri-head h1{font-size:36px}.miri-head p{font-size:16px;}
        }
        @media (max-width:820px){
            body.miri-auth-view-register .miri-auth-left{padding-top:28px;padding-bottom:22px;}
            body.miri-auth-view-register .miri-brand{margin-bottom:34px;}
            body.miri-auth-view-register .miri-head h1{font-size:30px;}
            body.miri-auth-view-register .miri-input{height:50px!important;}
            body.miri-auth-view-register .miri-submit{height:50px;}
            body.miri-auth-page{overflow:auto!important;}
            .miri-auth-shell{height:auto;min-height:100vh;overflow:visible;}
            .miri-auth-right{display:none}.miri-auth-left{width:100%;height:auto;min-height:100vh;padding:34px 24px 25px;overflow:hidden;}.miri-auth-main{height:auto;min-height:calc(100vh - 59px);max-width:540px}.miri-brand{margin-bottom:48px}.miri-footer{padding-top:38px}.miri-footer-links{gap:15px 22px;}
        }
        @media (max-width:520px){
            .miri-auth-left{padding:28px 20px 22px}.miri-brand img{width:120px;height:57px}.miri-head h1{font-size:32px}.miri-head p{font-size:16px}.miri-input{height:50px!important}.miri-submit{height:50px}.miri-footer-links{font-size:12px;gap:13px 18px;}
        }
    </style>
</head>
<body class="miri-auth-page miri-auth-view-<?php echo htmlspecialchars($authView, ENT_QUOTES, "UTF-8"); ?>
    <script>
        // Restore the saved theme as early as possible to prevent a light-mode flash during navigation.
        (function () {
            try {
                if (localStorage.getItem('nio-dark-mode') === '1') {
                    document.body.classList.add('dark-mode');
                }
            } catch (e) {}
        })();
    </script>">
    <div class="miri-auth-shell">
        <section class="miri-auth-left">
            <span class="miri-dots miri-dots-top"></span>
            <span class="miri-dots miri-dots-bottom"></span>
            <div class="miri-auth-main">
                <a href="html/index.html" class="miri-brand" aria-label="MIRI">
                    <img src="./assets/images/miri-login-logo.png" alt="MIRISOFT SOLUTIONS">
                </a>

                <div class="miri-head">
                    <h1><?php echo $authView === "login" ? "Welcome Back!" : htmlspecialchars($authTitle, ENT_QUOTES, "UTF-8"); ?></h1>
                    <p><?php echo $authView === "login" ? "Sign in to access your MIRI dashboard and manage your workspace." : htmlspecialchars($authDescription, ENT_QUOTES, "UTF-8"); ?></p>
                </div>

                <?php if($message !== ""){ ?>
                    <div class="miri-alert <?php echo $messageType === "success" ? "success" : ""; ?>" role="alert">
                        <?php echo htmlspecialchars($message, ENT_QUOTES, "UTF-8"); ?>
                    </div>
                <?php } ?>

                <?php if($authView === "login"){ ?>
                    <form action="<?php echo htmlspecialchars($loginUrl, ENT_QUOTES, "UTF-8"); ?>" method="POST" class="miri-form" autocomplete="off">
                        <div class="miri-form-group">
                            <div class="miri-label-row"><label class="miri-label" for="default-01">Email or Username</label></div>
                            <div class="miri-input-wrap">
                                <span class="miri-input-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m4 7 8 6 8-6"></path></svg></span>
                                <input type="text" name="email" class="miri-input" required id="default-01" placeholder="Enter your email address or username" value="<?php echo htmlspecialchars($_POST["email"] ?? "", ENT_QUOTES, "UTF-8"); ?>">
                            </div>
                        </div>
                        <div class="miri-form-group">
                            <div class="miri-label-row"><label class="miri-label" for="password">Passcode</label><a class="miri-link" href="<?php echo htmlspecialchars($forgotUrl, ENT_QUOTES, "UTF-8"); ?>">Forgot Code?</a></div>
                            <div class="miri-input-wrap">
                                <span class="miri-input-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="10" width="14" height="10" rx="2"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3"></path></svg></span>
                                <input type="password" name="password" class="miri-input" required id="password" placeholder="Enter your passcode" autocomplete="current-password">
                                <button type="button" class="miri-eye" data-target="password" aria-label="Show password"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"></path><circle cx="12" cy="12" r="2.2"></circle></svg></button>
                            </div>
                        </div>
                        <div class="miri-form-group" style="margin-bottom:0"><button type="submit" name="login" class="miri-submit">Sign In</button></div>
                    </form>
                    <!-- Registration link intentionally hidden. Account creation is available only to Super Admin from the logged-in header. -->
                <?php } elseif($authView === "login_otp"){ ?>
                    <form action="<?php echo htmlspecialchars($loginUrl, ENT_QUOTES, "UTF-8"); ?>?step=otp" method="POST" class="miri-form" autocomplete="off">
                        <div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="otp">Verification Code</label></div><div class="miri-input-wrap"><span class="miri-input-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="5" width="16" height="14" rx="2"></rect><path d="M8 9h8M8 13h8M8 17h4"></path></svg></span><input type="text" name="otp" class="miri-input" required id="otp" maxlength="6" pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" placeholder="Enter 6 digit OTP"></div></div>
                        <div class="miri-form-group" style="margin-bottom:0"><button type="submit" name="verify_otp" class="miri-submit">Verify OTP</button></div>
                    </form>
                    <div class="miri-note">Wrong email? <a href="<?php echo htmlspecialchars($loginPageUrl, ENT_QUOTES, "UTF-8"); ?>">Back to sign in</a></div>
                <?php } elseif($authView === "register"){ ?>
                    <form action="<?php echo htmlspecialchars($registerUrl, ENT_QUOTES, "UTF-8"); ?>" method="POST" class="miri-form" autocomplete="off">
                        <div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="register-username">Username</label></div><div class="miri-input-wrap"><input type="text" name="username" class="miri-input" required id="register-username" placeholder="Choose username" value="<?php echo htmlspecialchars($_POST["username"] ?? "", ENT_QUOTES, "UTF-8"); ?>"></div></div>
                        <div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="register-email">Email</label></div><div class="miri-input-wrap"><input type="email" name="register_email" class="miri-input" required id="register-email" placeholder="Enter email address" value="<?php echo htmlspecialchars($_POST["register_email"] ?? "", ENT_QUOTES, "UTF-8"); ?>"></div></div>
                        <div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="register-password">Passcode</label></div><div class="miri-input-wrap"><input type="password" name="register_password" class="miri-input" required id="register-password" placeholder="Create passcode" autocomplete="new-password"><button type="button" class="miri-eye" data-target="register-password" aria-label="Show password"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"></path><circle cx="12" cy="12" r="2.2"></circle></svg></button></div></div>
                        <div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="confirm-password">Confirm Passcode</label></div><div class="miri-input-wrap"><input type="password" name="confirm_password" class="miri-input" required id="confirm-password" placeholder="Confirm passcode" autocomplete="new-password"><button type="button" class="miri-eye" data-target="confirm-password" aria-label="Show password"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"></path><circle cx="12" cy="12" r="2.2"></circle></svg></button></div></div>
                        <div class="miri-form-group" style="margin-bottom:0"><button type="submit" name="register" class="miri-submit">Create Account</button></div>
                    </form>
                    <div class="miri-note" style="text-align:center;margin-top:14px;">
                        <a class="miri-link" href="<?php echo htmlspecialchars($dashboardUrl, ENT_QUOTES, "UTF-8"); ?>">Back to Dashboard</a>
                    </div>
                    <!-- Sign-in link intentionally hidden on the registration view. -->
                <?php } elseif($authView === "forgot"){ ?>
                    <form action="<?php echo htmlspecialchars($forgotUrl, ENT_QUOTES, "UTF-8"); ?>" method="POST" class="miri-form" autocomplete="off"><div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="reset-email">Email</label></div><div class="miri-input-wrap"><input type="email" name="reset_email" class="miri-input" required id="reset-email" placeholder="Enter your account email" value="<?php echo htmlspecialchars($_POST["reset_email"] ?? "", ENT_QUOTES, "UTF-8"); ?>"></div></div><div class="miri-form-group" style="margin-bottom:0"><button type="submit" name="send_reset_otp" class="miri-submit">Send OTP</button></div></form>
                    <div class="miri-note">Remember your passcode? <a href="<?php echo htmlspecialchars($loginPageUrl, ENT_QUOTES, "UTF-8"); ?>">Back to sign in</a></div>
                <?php } elseif($authView === "forgot_otp"){ ?>
                    <form action="<?php echo htmlspecialchars($forgotOtpUrl, ENT_QUOTES, "UTF-8"); ?>" method="POST" class="miri-form" autocomplete="off"><div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="reset-otp">Reset OTP</label></div><div class="miri-input-wrap"><input type="text" name="reset_otp" class="miri-input" required id="reset-otp" maxlength="6" pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" placeholder="Enter 6 digit OTP"></div></div><div class="miri-form-group" style="margin-bottom:0"><button type="submit" name="verify_reset_otp" class="miri-submit">Verify OTP</button></div></form>
                    <div class="miri-note">Didn't get OTP? <a href="<?php echo htmlspecialchars($forgotUrl, ENT_QUOTES, "UTF-8"); ?>">Send again</a></div>
                <?php } elseif($authView === "reset"){ ?>
                    <form action="<?php echo htmlspecialchars($resetUrl, ENT_QUOTES, "UTF-8"); ?>" method="POST" class="miri-form" autocomplete="off"><div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="new-password">New Passcode</label></div><div class="miri-input-wrap"><input type="password" name="new_password" class="miri-input" required id="new-password" placeholder="Enter new passcode" autocomplete="new-password"><button type="button" class="miri-eye" data-target="new-password" aria-label="Show password"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"></path><circle cx="12" cy="12" r="2.2"></circle></svg></button></div></div><div class="miri-form-group"><div class="miri-label-row"><label class="miri-label" for="confirm-new-password">Confirm Passcode</label></div><div class="miri-input-wrap"><input type="password" name="confirm_new_password" class="miri-input" required id="confirm-new-password" placeholder="Confirm new passcode" autocomplete="new-password"><button type="button" class="miri-eye" data-target="confirm-new-password" aria-label="Show password"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"></path><circle cx="12" cy="12" r="2.2"></circle></svg></button></div></div><div class="miri-form-group" style="margin-bottom:0"><button type="submit" name="reset_password" class="miri-submit">Reset Password</button></div></form>
                <?php } ?>

                <footer class="miri-footer">
                    <div class="miri-copyright">&copy; 2026 Miri. All Rights Reserved.</div>
                </footer>
            </div>
        </section>
        <section class="miri-auth-right" aria-label="MIRI security"><div class="miri-right-visual" aria-hidden="true"></div><span class="miri-card-shine" aria-hidden="true"></span></section>
    </div>
    <script>
        document.addEventListener('DOMContentLoaded', function(){
            document.querySelectorAll('.miri-eye').forEach(function(btn){
                btn.addEventListener('click', function(){
                    var input = document.getElementById(btn.getAttribute('data-target'));
                    if(!input) return;
                    var showing = input.type === 'text';
                    input.type = showing ? 'password' : 'text';
                    btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
                });
            });
        });
    </script>
    <script src="./assets/js/bundle.js?ver=3.2.3"></script>
    <script src="./assets/js/scripts.js?ver=3.2.4"></script>
    <!-- Token Manager for Refresh Token Support -->
    <script src="./assets/js/token-manager.js?ver=1.0.3"></script>
    <!-- select region modal -->
    <div class="modal fade" tabindex="-1" role="dialog" id="region">
        <div class="modal-dialog modal-lg" role="document">
            <div class="modal-content">
                <a href="#" class="close" data-bs-dismiss="modal"><em class="icon ni ni-cross-sm"></em></a>
                <div class="modal-body modal-body-md">
                    <h5 class="title mb-4">Select Your Country</h5>
                    <div class="nk-country-region">
                        <ul class="country-list text-center gy-2">
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/arg.png" alt="" class="country-flag">
                                    <span class="country-name">Argentina</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/aus.png" alt="" class="country-flag">
                                    <span class="country-name">Australia</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/bangladesh.png" alt="" class="country-flag">
                                    <span class="country-name">Bangladesh</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/canada.png" alt="" class="country-flag">
                                    <span class="country-name">Canada <small>(English)</small></span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/china.png" alt="" class="country-flag">
                                    <span class="country-name">Centrafricaine</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/china.png" alt="" class="country-flag">
                                    <span class="country-name">China</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/french.png" alt="" class="country-flag">
                                    <span class="country-name">France</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/germany.png" alt="" class="country-flag">
                                    <span class="country-name">Germany</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/iran.png" alt="" class="country-flag">
                                    <span class="country-name">Iran</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/italy.png" alt="" class="country-flag">
                                    <span class="country-name">Italy</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/mexico.png" alt="" class="country-flag">
                                    <span class="country-name">México</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/philipine.png" alt="" class="country-flag">
                                    <span class="country-name">Philippines</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/portugal.png" alt="" class="country-flag">
                                    <span class="country-name">Portugal</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/s-africa.png" alt="" class="country-flag">
                                    <span class="country-name">South Africa</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/spanish.png" alt="" class="country-flag">
                                    <span class="country-name">Spain</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/switzerland.png" alt="" class="country-flag">
                                    <span class="country-name">Switzerland</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/uk.png" alt="" class="country-flag">
                                    <span class="country-name">United Kingdom</span>
                                </a>
                            </li>
                            <li>
                                <a href="#" class="country-item">
                                    <img src="./images/flags/english.png" alt="" class="country-flag">
                                    <span class="country-name">United State</span>
                                </a>
                            </li>
                        </ul>
                    </div>
                </div>
            </div><!-- .modal-content -->
        </div><!-- .modla-dialog -->
    </div><!-- .modal -->

</html>