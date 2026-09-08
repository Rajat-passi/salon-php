<?php
// include("config.php");

// $email = $_GET['email'];
// $message = "";

// if(isset($_POST['verify'])){

//     $otp = $_POST['otp'];

//     $check = mysqli_query($conn, "SELECT * FROM password_resets WHERE email='$email' AND otp='$otp'");

//     if(mysqli_num_rows($check) > 0){

//         header("Location: reset_password.php?email=$email");
//         exit();

//     } else {
//         $message = "Invalid OTP";
//     }
// }

// --------------------------------------

include("config/database.php");
// include("config.php");

$email = $_GET['email'] ?? '';

$message = "";

if(isset($_POST['verify'])){

    $otp = $_POST['otp'];

    $query = mysqli_query(
        $conn,
        "SELECT * FROM password_resets
         WHERE email='$email'
         AND otp='$otp'"
    );

    if(mysqli_num_rows($query) > 0){

        $row = mysqli_fetch_assoc($query);

        if(
            strtotime($row['expires_at'])
            > time()
        ){

            header(
            "Location: reset_password.php?email="
            . urlencode($email));

            exit();

        }else{

            $message = "OTP Expired";
        }

    }else{

        $message = "Invalid OTP";
    }
}
// --------------------------------------

?>

<!DOCTYPE html>
<html>
<head>
    <title>Verify OTP</title>
</head>
<body>

<div class="container">

    <h2>Enter OTP</h2>

    <form method="POST">

        <input type="text" name="otp" placeholder="Enter OTP" required>

        <button type="submit" name="verify">Verify OTP</button>

    </form>

    <p><?php echo $message; ?></p>

</div>

</body>
</html>
