import crypto from "crypto";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import { sendAdminNotification, sendMail } from "../services/mailer.js";

dotenv.config();

const JWT_SECRET = process.env.JWT_SECRET || "utilix_super_secret";
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "7d";

function signToken(userId) {
  return jwt.sign({ id: userId }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN
  });
}

function createSendToken(user, statusCode, res) {
  const token = signToken(user.id || user._id);
  const safeUser = { id: user.id ?? user._id, email: user.email, role: user.role };
  res.status(statusCode).json({
    status: "success",
    token,
    data: {
      user: safeUser
    }
  });
}

export async function signup(req, res, next) {
  try {
    const { email, password, role } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const existingUser = await User.findOne({ email: email.toLowerCase().trim() });
    if (existingUser) {
      return res.status(409).json({ error: "A user with that email already exists." });
    }

    const user = await User.create({
      email: email.toLowerCase().trim(),
      password,
      role: role || "user"
    });

    try {
      await sendAdminNotification(user);
    } catch (mailerError) {
      console.error("Admin notification email failed:", mailerError);
    }

    createSendToken(user, 201, res);
  } catch (error) {
    next(error);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() }).select("+password");
    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    createSendToken(user, 200, res);
  } catch (error) {
    next(error);
  }
}

export async function forgotPassword(req, res, next) {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: "Email is required to reset password." });
    }

    const user = await User.findOne({ email: email.toLowerCase().trim() });
    if (!user) {
      return res.status(404).json({ error: "No user found with that email." });
    }

    const resetToken = user.createPasswordResetToken();
    await user.save({ validateBeforeSave: false });

    const resetUrl = `${req.protocol}://${req.get("host")}/api/auth/reset-password/${resetToken}`;
    const message = `You requested a password reset. Use the link below to reset your password:\n\n${resetUrl}\n\nIf you did not request this, please ignore this email.`;

    try {
      await sendMail({
        to: user.email,
        subject: "Your UTILIX Password Reset Link",
        text: message,
        html: `<p>${message.replace(/\n/g, "<br />")}</p>`
      });

      res.status(200).json({ status: "success", message: "Password reset email sent." });
    } catch (mailError) {
      user.passwordResetToken = undefined;
      user.passwordResetExpires = undefined;
      await user.save({ validateBeforeSave: false });
      return res.status(500).json({ error: "Unable to send password reset email. Please try again later." });
    }
  } catch (error) {
    next(error);
  }
}

export async function resetPassword(req, res, next) {
  try {
    const resetToken = req.params.token || req.body.token;
    const { password } = req.body;

    if (!resetToken || !password) {
      return res.status(400).json({ error: "Reset token and new password are required." });
    }

    const hashedToken = crypto.createHash("sha256").update(resetToken).digest("hex");
    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() }
    });

    if (!user) {
      return res.status(400).json({ error: "Token is invalid or has expired." });
    }

    user.password = password;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    await user.save();

    createSendToken(user, 200, res);
  } catch (error) {
    next(error);
  }
}
