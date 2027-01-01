import { z } from "zod";

const email = z.string().trim().email("Enter a valid email address");

const name = (label: string) =>
  z.string().trim().min(1, `${label} is required`).max(100, `${label} can be at most 100 characters`);

export const CreateUserSchema = z.object({
  // Stored in lowercase, so one address can't belong to two accounts
  username: email.toLowerCase(),
  password: z
    .string()
    .min(3, "Password must be at least 3 characters")
    .max(30, "Password can be at most 30 characters"),
  firstName: name("First name"),
  lastName: name("Last name"),
});

export const signinSchema = z.object({
  // Case is kept: findUserByEmail needs the address exactly as typed
  username: email,
  password: z.string(),
});

export const CreateRoomSchema = z.object({
  name: z.string().min(3).max(20),
});
