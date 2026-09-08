<?php
// include("config.php");

// $token = $_GET['token'] ?? '';
// $message = "";

// // check token valid
// $check = mysqli_query($conn, "SELECT * FROM password_resets WHERE token='$token'");

// if(mysqli_num_rows($check) == 0){
//     die("Invalid or expired link");
// }

// $data = mysqli_fetch_assoc($check);

// // expiry check
// if(strtotime($data['expires_at']) < time()){
//     die("Link expired");
// }

// $email = $data['email'];

// if(isset($_POST['reset'])){

//     $password = password_hash($_POST['password'], PASSWORD_DEFAULT);

//     mysqli_query($conn, "UPDATE users SET password='$password' WHERE email='$email'");

//     mysqli_query($conn, "DELETE FROM password_resets WHERE email='$email'");

//     echo "Password Reset Successful. <a href='login.php'>Login</a>";
//     exit();
// }

// -------------------------------------------------

include("config/database.php");
// include("config.php");

$message = "";

$email = $_GET['email'] ?? '';

if(empty($email)){
    die("Invalid Request");
}

if(isset($_POST['reset'])){

    $password = password_hash(
        $_POST['password'],
        PASSWORD_DEFAULT
    );

    mysqli_query(
        $conn,
        "UPDATE users
         SET password='$password'
         WHERE email='$email'"
    );

    mysqli_query(
        $conn,
        "DELETE FROM password_resets
         WHERE email='$email'"
    );

    echo "
    Password Updated Successfully.
    <a href='login.php'>
    Login
    </a>";

    exit();
}
// -------------------------------------------------

?>

<!DOCTYPE html>
<html>
<head>
    <title>Reset Password</title>
</head>
<body>

<h2>Reset Password</h2>

<form method="POST">
    <input type="password" name="password" placeholder="New Password" required>
    <button type="submit" name="reset">Reset</button>
</form>

<p><?php echo $message; ?></p>

</body>
</html>
