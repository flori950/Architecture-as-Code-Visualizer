# A photo service on AWS. The website and its databases have a network of
# their own, everything else is rented from AWS by the hour.
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "db_password" {
  type      = string
  sensitive = true
}

resource "aws_vpc" "photos" {
  cidr_block = "10.0.0.0/16"
}

resource "aws_subnet" "public" {
  count      = 2
  vpc_id     = aws_vpc.photos.id
  cidr_block = "10.0.${count.index}.0/24"
}

resource "aws_subnet" "private" {
  count      = 2
  vpc_id     = aws_vpc.photos.id
  cidr_block = "10.0.${count.index + 10}.0/24"
}

# ---- Who may talk to whom

resource "aws_security_group" "entrance" {
  vpc_id = aws_vpc.photos.id

  ingress {
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_security_group" "website" {
  vpc_id = aws_vpc.photos.id

  ingress {
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [aws_security_group.entrance.id]
  }
}

resource "aws_security_group" "stores" {
  vpc_id = aws_vpc.photos.id

  dynamic "ingress" {
    for_each = [5432, 6379]
    content {
      from_port       = ingress.value
      to_port         = ingress.value
      protocol        = "tcp"
      security_groups = [aws_security_group.website.id, aws_security_group.maintenance.id]
    }
  }
}

resource "aws_security_group" "maintenance" {
  vpc_id = aws_vpc.photos.id

  ingress {
    from_port   = 22
    to_port     = 22
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# ---- The way in

resource "aws_cloudfront_distribution" "cdn" {
  enabled = true

  origin {
    origin_id   = "website"
    domain_name = aws_lb.entrance.dns_name
  }

  origin {
    origin_id   = "photos"
    domain_name = aws_s3_bucket.photos.bucket_regional_domain_name
  }
}

resource "aws_lb" "entrance" {
  load_balancer_type = "application"
  subnets            = aws_subnet.public[*].id
  security_groups    = [aws_security_group.entrance.id]
}

resource "aws_lb_target_group" "website" {
  port        = 8080
  protocol    = "HTTP"
  target_type = "ip"
  vpc_id      = aws_vpc.photos.id
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.entrance.arn
  port              = 443
  protocol          = "HTTPS"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.website.arn
  }
}

# ---- The website

resource "aws_ecs_cluster" "photos" {
  name = "photos"
}

resource "aws_ecs_task_definition" "website" {
  family                   = "website"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024

  container_definitions = jsonencode([{
    name  = "website"
    image = "ghcr.io/photos/website:3"
    environment = [
      { name = "DB_HOST", value = aws_db_instance.albums.address },
      { name = "REDIS_HOST", value = aws_elasticache_cluster.sessions.cache_nodes[0].address },
      { name = "UPLOAD_QUEUE", value = aws_sqs_queue.uploads.url },
      { name = "BUCKET", value = aws_s3_bucket.photos.bucket },
    ]
  }])
}

resource "aws_ecs_service" "website" {
  name            = "website"
  cluster         = aws_ecs_cluster.photos.id
  task_definition = aws_ecs_task_definition.website.arn
  launch_type     = "FARGATE"
  desired_count   = 3

  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.website.id]
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.website.arn
    container_name   = "website"
    container_port   = 8080
  }
}

# ---- What it remembers

resource "aws_db_subnet_group" "stores" {
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_instance" "albums" {
  engine                 = "postgres"
  instance_class         = "db.t4g.medium"
  allocated_storage      = 50
  username               = "photos"
  password               = var.db_password
  multi_az               = true
  db_subnet_group_name   = aws_db_subnet_group.stores.name
  vpc_security_group_ids = [aws_security_group.stores.id]
}

resource "aws_elasticache_subnet_group" "stores" {
  name       = "stores"
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_elasticache_cluster" "sessions" {
  cluster_id         = "sessions"
  engine             = "redis"
  node_type          = "cache.t4g.small"
  num_cache_nodes    = 1
  subnet_group_name  = aws_elasticache_subnet_group.stores.name
  security_group_ids = [aws_security_group.stores.id]
}

# ---- Every upload gets a small preview

resource "aws_s3_bucket" "photos" {
  bucket = "photos-originals"
}

resource "aws_sqs_queue" "uploads" {
  name = "uploads"
}

resource "aws_lambda_function" "previews" {
  function_name = "previews"
  package_type  = "Image"
  image_uri     = "ghcr.io/photos/previews:2"
  role          = aws_iam_role.previews.arn

  environment {
    variables = {
      BUCKET = aws_s3_bucket.photos.bucket
    }
  }
}

resource "aws_lambda_event_source_mapping" "uploads" {
  event_source_arn = aws_sqs_queue.uploads.arn
  function_name    = aws_lambda_function.previews.arn
}

resource "aws_iam_role" "previews" {
  name = "previews"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

# ---- For repairs by hand

resource "aws_instance" "maintenance" {
  ami                         = "ami-0abcdef1234567890"
  instance_type               = "t4g.nano"
  subnet_id                   = aws_subnet.public[0].id
  vpc_security_group_ids      = [aws_security_group.maintenance.id]
  associate_public_ip_address = true
}
