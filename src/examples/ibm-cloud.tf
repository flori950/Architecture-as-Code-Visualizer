# A university publishes its timetable on IBM Cloud.
terraform {
  required_providers {
    ibm = {
      source  = "IBM-Cloud/ibm"
      version = "~> 1.87"
    }
  }
}

variable "zone" {
  default = "eu-de-1"
}

variable "image_id" {
  type = string
}

resource "ibm_is_vpc" "campus" {
  name = "campus"
}

resource "ibm_is_subnet" "campus" {
  name                     = "campus"
  vpc                      = ibm_is_vpc.campus.id
  zone                     = var.zone
  total_ipv4_address_count = 256
}

resource "ibm_is_security_group" "website" {
  name = "website"
  vpc  = ibm_is_vpc.campus.id
}

resource "ibm_is_security_group_rule" "https" {
  group     = ibm_is_security_group.website.id
  direction = "inbound"
  remote    = "0.0.0.0/0"
  protocol  = "tcp"
  port_min  = 443
  port_max  = 443
}

resource "ibm_is_security_group" "planner" {
  name = "planner"
  vpc  = ibm_is_vpc.campus.id
}

resource "ibm_is_security_group_rule" "from_website" {
  group     = ibm_is_security_group.planner.id
  direction = "inbound"
  remote    = ibm_is_security_group.website.id
  protocol  = "tcp"
  port_min  = 8080
  port_max  = 8080
}

# Meant for one afternoon, and still open.
resource "ibm_is_security_group_rule" "remote_desktop" {
  group     = ibm_is_security_group.planner.id
  direction = "inbound"
  remote    = "0.0.0.0/0"
  protocol  = "tcp"
  port_min  = 3389
  port_max  = 3389
}

resource "ibm_is_lb" "entrance" {
  name    = "entrance"
  type    = "public"
  subnets = [ibm_is_subnet.campus.id]
}

resource "ibm_is_lb_pool" "website" {
  name           = "website"
  lb             = ibm_is_lb.entrance.id
  algorithm      = "round_robin"
  protocol       = "https"
  health_delay   = 30
  health_retries = 3
  health_timeout = 10
  health_type    = "https"
}

resource "ibm_is_lb_listener" "https" {
  lb           = ibm_is_lb.entrance.id
  port         = 443
  protocol     = "https"
  default_pool = ibm_is_lb_pool.website.id
}

resource "ibm_is_lb_pool_member" "website" {
  count          = 2
  lb             = ibm_is_lb.entrance.id
  pool           = element(split("/", ibm_is_lb_pool.website.id), 1)
  port           = 443
  target_address = ibm_is_instance.website[count.index].primary_network_interface[0].primary_ip[0].address
}

resource "ibm_is_instance" "website" {
  count   = 2
  name    = "website-${count.index + 1}"
  image   = var.image_id
  profile = "bx2-2x8"
  vpc     = ibm_is_vpc.campus.id
  zone    = var.zone
  keys    = []

  primary_network_interface {
    subnet          = ibm_is_subnet.campus.id
    security_groups = [ibm_is_security_group.website.id]
  }

  user_data = <<-EOT
    #cloud-config
    write_files:
      - path: /etc/website.env
        content: |
          PLANNER_URL=http://${ibm_is_instance.planner.primary_network_interface[0].primary_ip[0].address}:8080
          HANDOUTS=${ibm_cos_bucket.handouts.s3_endpoint_public}
  EOT
}

resource "ibm_is_instance" "planner" {
  name    = "planner"
  image   = var.image_id
  profile = "bx2-4x16"
  vpc     = ibm_is_vpc.campus.id
  zone    = var.zone
  keys    = []

  primary_network_interface {
    subnet          = ibm_is_subnet.campus.id
    security_groups = [ibm_is_security_group.planner.id]
  }

  user_data = "DATABASE=${ibm_database.timetable.id}"
}

resource "ibm_is_floating_ip" "planner" {
  name   = "planner"
  target = ibm_is_instance.planner.primary_network_interface[0].id
}

resource "ibm_database" "timetable" {
  name              = "timetable"
  service           = "databases-for-postgresql"
  plan              = "standard"
  location          = "eu-de"
  service_endpoints = "private"
}

resource "ibm_resource_instance" "storage" {
  name     = "storage"
  service  = "cloud-object-storage"
  plan     = "standard"
  location = "global"
}

resource "ibm_cos_bucket" "handouts" {
  bucket_name          = "handouts"
  resource_instance_id = ibm_resource_instance.storage.id
  region_location      = "eu-de"
  storage_class        = "smart"
}
