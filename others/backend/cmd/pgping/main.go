package main

import (
	"fmt"
	"os"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

func try(dsn, label string) {
	_, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		fmt.Println(label, "FAIL:", err)
		return
	}
	fmt.Println(label, "OK")
}

func main() {
	pwd := os.Getenv("PGPWD")
	if pwd == "" {
		fmt.Println("PGPWD 未设置，示例 DSN 需要填写密码；请设置 PGPWD 后重试")
		os.Exit(1)
	}
	try("postgresql://postgres:"+pwd+"@db.<project-ref>.supabase.co:5432/postgres?sslmode=require", "old-direct")
	try("postgresql://postgres:"+pwd+"@db.<project-ref>.supabase.co:5432/postgres?sslmode=require", "new-direct")
	try("postgresql://postgres.<project-ref>:"+pwd+"@aws-0-<region>.pooler.supabase.com:6543/postgres?sslmode=require", "new-pooler")
}
