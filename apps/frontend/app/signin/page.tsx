"use client";
import { AuthPage } from "../components/AuthPage";
import { useRouter } from "next/navigation";
import axios from "axios";
import toast from "react-hot-toast";
import { HTTP_BACKEND } from "@/config";
import { useState } from "react";
import { useAuthStore } from "@/lib/store/authStore";
import { useQueryClient } from "@tanstack/react-query";

export default function Signin() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const { setUser } = useAuthStore();

  async function handleSignup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    const formData = new FormData(event.currentTarget);
    const userData = {
      username: formData.get("email"),
      password: formData.get("password"),
    };

    try {
      const response = await axios.post(`${HTTP_BACKEND}/signin`, userData, {
        headers: { "Content-Type": "application/json" },
        withCredentials: true,
      });

      const user = response.data?.user;

      if (user) {
        setUser(user);
        queryClient.clear();
        toast.success("Signed in successfully!");
        router.push("/room");
      } else {
        toast.error("Signin failed: Invalid server response");
      }
    } catch (error: any) {
      const errorMessage = error.response?.data?.message || "Signin failed";
      toast.error(errorMessage);
      console.error("Signin Error:", error.response?.data || error.message);
    } finally {
      setLoading(false);
    }
  }

  return <AuthPage isSignin={true} handle={handleSignup} loading={loading}></AuthPage>;
}