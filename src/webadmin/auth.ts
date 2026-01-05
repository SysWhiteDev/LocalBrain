import bcrypt from "bcryptjs";
import { Router, type NextFunction, type Request, type Response } from "express";
import * as z from "zod";
import db from "../utils/db";
import jwt from "jsonwebtoken";

const authRouter = Router();

authRouter.get("/login", (req, res) => {
    res.render("auth/login.j2", {
    });
});

authRouter.post("/login", async (req, res) => {
    const { password } = req.body;
    const credentials = await db.credentials.findFirst();
    if (!credentials) {
        res.status(500).send("No credentials found, please register first.");
        return;
    }

    const passwordMatch = await bcrypt.compare(password, credentials.password);
    if (!passwordMatch) {
        res.render("auth/login.j2", { error: "Invalid password", password });
        return;
    }

    const token = jwt.sign({ id: credentials.id }, process.env.JWT_SECRET as string, { expiresIn: '1h' });

    res.cookie("authorization", token, { httpOnly: true, expires: new Date(Date.now() + 1 * 60 * 60 * 1000) });
    res.redirect("/");
});

authRouter.get("/register", (req, res) => {
    res.render("auth/register.j2");
});

authRouter.post("/register", async (req, res) => {
    if (await db.credentials.count() > 0) {
        res.status(403).send("Registration is disabled");
        return;
    }

    const { password, confirmPassword } = req.body;

    if (password !== confirmPassword) {
        res.render("auth/register.j2", { error: "Passwords do not match, check the password again", password });
        return;
    }

    try {
        const passwordSchema = z.string().min(8, "Password must be at least 8 characters long");
        passwordSchema.parse(password);
    } catch (e: any) {
        if (e instanceof z.ZodError) {
            res.render("auth/register.j2", { error: e.issues[0]?.message, password });
        } else {
            res.render("auth/register.j2", { error: "An unknown error occurred", password });
        }
        return;
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await db.credentials.create({
        data: {
            password: hashedPassword
        }
    });

    res.redirect("/auth/login");
})

authRouter.get("/logout", (req, res) => {
    res.clearCookie("authorization");
    res.redirect("/auth/login");
});

const authMiddleware = async (req: Request, res: Response, next: NextFunction) => {
    if (req.url.startsWith("/auth") || req.url.startsWith("/public")) {
        return next();
    }
    const redirectToAuth = async () => {
        if (await db.credentials.count() > 0) {
            res.redirect("/auth/login");
            return;
        } else {
            res.redirect("/auth/register");
            return;
        }
    }

    const token = req.cookies.authorization || null;
    if (!token) {
        return redirectToAuth();
    }

    try {
        jwt.verify(token, process.env.JWT_SECRET as string);
    } catch (e) {
        console.log(e)
        return redirectToAuth();
    }

    next();
}

export default authRouter;
export { authMiddleware };